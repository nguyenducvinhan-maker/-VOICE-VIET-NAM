import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';

let workerConfigured = false;

async function ensurePdfWorker(): Promise<void> {
  if (workerConfigured || typeof window === 'undefined') return;
  try {
    const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    if (workerModule?.default) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;
      workerConfigured = true;
    }
  } catch {
    // Fallback if worker url import is unavailable in non-Vite environments
  }
}

function cleanSrtContent(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^\d+\s*$/gm, '')
    .replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanHtmlContent(raw: string): string {
  if (typeof DOMParser === 'undefined') return raw.replace(/<[^>]+>/g, ' ');
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  doc.querySelectorAll('script, style, nav, footer, header').forEach((el) => el.remove());
  return (doc.body.textContent || '').replace(/\s{2,}/g, ' ').trim();
}

// Fast chunked ArrayBuffer -> Base64 converter
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

// Perform AI OCR via server /api/ocr for images or scanned PDFs
async function performAiOcr(
  base64Data: string,
  mimeType: string,
  prompt?: string
): Promise<string> {
  const res = await fetch('/api/ocr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mimeType,
      data: base64Data,
      prompt:
        prompt ||
        'Trích xuất toàn bộ văn bản tiếng Việt từ tài liệu hình ảnh hoặc PDF này một cách chính xác nhất, giữ nguyên cấu trúc đoạn văn, không thêm lời bình.',
    }),
  });

  const rawBody = await res.text();
  let parsed: { text?: string; error?: string } | null = null;
  try {
    parsed = JSON.parse(rawBody) as { text?: string; error?: string };
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const fallbackErr =
      res.status === 413
        ? 'Tệp quá lớn để gửi trực tiếp qua OCR.'
        : `Máy chủ OCR trả về lỗi HTTP ${res.status}.`;
    throw new Error(parsed?.error || fallbackErr);
  }

  if (!parsed) {
    throw new Error('Phản hồi từ máy chủ OCR không đúng định dạng JSON.');
  }

  return parsed.text || '';
}

async function ocrPdfPagesAsImages(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  onProgress?: (status: string) => void
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Không thể kết xuất trang PDF ngoài trình duyệt.');
  }

  const maxPages = Math.min(pdfDoc.numPages, 35);
  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    onProgress?.(`Đang nhận dạng văn bản (OCR) trang ${pageNum}/${maxPages}...`);
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.split(',')[1] || '';
    canvas.width = 0;
    canvas.height = 0;

    if (!base64) continue;
    const text = await performAiOcr(
      base64,
      'image/jpeg',
      `Trích xuất toàn bộ văn bản tiếng Việt trên trang sách số ${pageNum} này, giữ nguyên đoạn văn, bỏ qua số trang rìa nếu không cần thiết.`
    );
    if (text.trim()) {
      pageTexts.push(text.trim());
    }
  }

  if (pdfDoc.numPages > maxPages && pageTexts.length > 0) {
    pageTexts.push(
      `[Lưu ý: Sách PDF dạng ảnh quét gồm ${pdfDoc.numPages} trang, hệ thống đã trích xuất ${maxPages} trang đầu tiên.]`
    );
  }

  return pageTexts.join('\n\n');
}

// Parse PRC / MOBI PalmDoc format
async function parsePrcFile(arrayBuffer: ArrayBuffer): Promise<string> {
  const dataView = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 78) {
    return new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
  }

  const numRecords = dataView.getUint16(76, false);
  const textChunks: string[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const cp1250Decoder = new TextDecoder('windows-1250', { fatal: false });

  const fullText = decoder.decode(arrayBuffer);
  if (fullText.includes('book') || fullText.length < 50000) {
    const cleaned = fullText
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (cleaned.length > 50) {
      return cleaned;
    }
  }

  for (let i = 0; i < numRecords; i++) {
    const recordHeaderOffset = 78 + i * 8;
    if (recordHeaderOffset + 8 > arrayBuffer.byteLength) break;
    const recordOffset = dataView.getUint32(recordHeaderOffset, false);
    const nextOffset =
      i + 1 < numRecords
        ? dataView.getUint32(78 + (i + 1) * 8, false)
        : arrayBuffer.byteLength;
    if (recordOffset >= arrayBuffer.byteLength || nextOffset <= recordOffset) continue;

    const recordBytes = new Uint8Array(arrayBuffer, recordOffset, nextOffset - recordOffset);
    let chunk = '';
    try {
      chunk = decoder.decode(recordBytes);
    } catch {
      try {
        chunk = cp1250Decoder.decode(recordBytes);
      } catch {
        continue;
      }
    }
    const cleanChunk = chunk
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (cleanChunk.length > 10) {
      textChunks.push(cleanChunk);
    }
  }

  if (textChunks.length > 0) {
    return textChunks.join('\n\n');
  }

  return fullText
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function parseDocumentFile(
  file: File,
  onProgress?: (status: string) => void
): Promise<{ title: string; content: string }> {
  const lowerName = file.name.toLowerCase();
  const arrayBuffer = await file.arrayBuffer();
  let content = '';

  if (lowerName.endsWith('.docx')) {
    onProgress?.('Đang đọc tài liệu Word (.docx)...');
    const result = await mammoth.extractRawText({ arrayBuffer });
    content = result.value || '';
  } else if (lowerName.endsWith('.pdf')) {
    await ensurePdfWorker();
    let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
    let pdfOpenError: unknown = null;

    try {
      onProgress?.('Đang mở tệp sách PDF...');
      // Pass a cloned Uint8Array so the original arrayBuffer is never detached by the worker
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer.slice(0)),
      });
      pdfDoc = await loadingTask.promise;

      const textPages: string[] = [];
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        if (pageNum === 1 || pageNum % 5 === 0 || pageNum === pdfDoc.numPages) {
          onProgress?.(`Đang trích xuất văn bản PDF (trang ${pageNum}/${pdfDoc.numPages})...`);
        }
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        let pageText = '';
        for (const item of textContent.items as Array<{ str?: string; hasEOL?: boolean }>) {
          if (typeof item.str === 'string') {
            pageText += item.str;
            pageText += item.hasEOL ? '\n' : ' ';
          }
        }
        const normalizedPage = pageText
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        if (normalizedPage) {
          textPages.push(normalizedPage);
        }
      }
      content = textPages.join('\n\n');
    } catch (err) {
      pdfOpenError = err;
      content = '';
    }

    // If PDF text is empty or too short (scanned PDF), use AI OCR fallback
    if (!content.trim() || content.trim().length < 20) {
      try {
        if (pdfDoc && pdfDoc.numPages > 0) {
          if (pdfDoc.numPages <= 12 && arrayBuffer.byteLength <= 10 * 1024 * 1024) {
            onProgress?.('PDF dạng ảnh quét — đang nhận dạng văn bản bằng AI OCR...');
            try {
              content = await performAiOcr(
                arrayBufferToBase64(arrayBuffer),
                'application/pdf'
              );
            } catch {
              content = await ocrPdfPagesAsImages(pdfDoc, onProgress);
            }
          } else {
            content = await ocrPdfPagesAsImages(pdfDoc, onProgress);
          }
        } else if (arrayBuffer.byteLength <= 15 * 1024 * 1024) {
          onProgress?.('Đang gửi PDF tới bộ nhận dạng AI OCR...');
          content = await performAiOcr(arrayBufferToBase64(arrayBuffer), 'application/pdf');
        } else {
          const openMsg =
            pdfOpenError instanceof Error ? pdfOpenError.message : 'Không đọc được cấu trúc PDF';
          throw new Error(
            `Tệp PDF lớn (${Math.round(arrayBuffer.byteLength / 1024 / 1024)}MB) và không trích xuất trực tiếp được: ${openMsg}`
          );
        }
      } catch (ocrErr) {
        const reason = ocrErr instanceof Error ? ocrErr.message : 'Không xác định';
        throw new Error(
          'Không đọc được nội dung sách PDF này (có thể là PDF scan hoặc bảo mật). Chi tiết: ' +
            reason
        );
      }
    }
  } else if (
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp')
  ) {
    onProgress?.('Đang nhận dạng văn bản từ hình ảnh (AI OCR)...');
    content = await performAiOcr(
      arrayBufferToBase64(arrayBuffer),
      file.type || 'image/png'
    );
  } else if (lowerName.endsWith('.prc') || lowerName.endsWith('.mobi')) {
    onProgress?.('Đang giải mã sách PRC/MOBI...');
    content = await parsePrcFile(arrayBuffer);
  } else if (lowerName.endsWith('.srt')) {
    const raw = new TextDecoder('utf-8').decode(arrayBuffer);
    content = cleanSrtContent(raw);
  } else if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    const raw = new TextDecoder('utf-8').decode(arrayBuffer);
    content = cleanHtmlContent(raw);
  } else {
    content = new TextDecoder('utf-8').decode(arrayBuffer);
  }

  const title = file.name.replace(/\.[^.]+$/, '');
  return {
    title: title.trim() || 'Tài liệu nhập',
    content: content.trim(),
  };
}
