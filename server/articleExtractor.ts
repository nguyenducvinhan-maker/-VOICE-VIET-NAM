export interface ExtractedArticle {
  title: string;
  content: string;
  source: string;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    ) {
      return true;
    }
  }
  return false;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export async function extractArticleFromUrl(rawUrl: string): Promise<ExtractedArticle> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error('Đường dẫn URL không hợp lệ.');
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ đường dẫn HTTP hoặc HTTPS.');
  }

  if (isPrivateOrLocalHostname(parsedUrl.hostname)) {
    throw new Error('Không thể truy cập địa chỉ mạng nội bộ.');
  }

  const response = await fetch(parsedUrl.toString(), {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Không tải được trang web (HTTP ${response.status}).`);
  }

  const contentType = response.headers.get('content-type') || '';
  const body = await response.text();

  if (contentType.includes('text/plain')) {
    return {
      title: parsedUrl.hostname,
      content: body.trim(),
      source: parsedUrl.hostname,
    };
  }

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body);
  const rawTitle = h1Match ? stripTags(h1Match[1]) : titleMatch ? stripTags(titleMatch[1]) : parsedUrl.hostname;

  const fckMatch = /<article[^>]*class=["'][^"']*fck_detail[^"']*["'][^>]*>([\s\S]*?)<\/article>/i.exec(body);
  const articleMatches = Array.from(body.matchAll(/<article[^>]*>([\s\S]*?)<\/article>/gi)).map(
    (m) => m[1]
  );
  const longestArticle = articleMatches.sort((a, b) => stripTags(b).length - stripTags(a).length)[0];
  const mainMatch = /<main[^>]*>([\s\S]*?)<\/main>/i.exec(body);
  const descMatch = /<p[^>]*class=["'][^"']*description[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(body);
  const leadText = descMatch ? stripTags(descMatch[1]) : '';
  let targetHtml = fckMatch?.[1] || longestArticle || mainMatch?.[1] || body;
  if (leadText && !stripTags(targetHtml).includes(leadText)) {
    targetHtml = `<p>${leadText}</p>${targetHtml}`;
  }

  // Remove non-content elements
  targetHtml = targetHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  const paragraphs: string[] = [];
  const blockRegex = /<(p|h2|h3|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(targetHtml)) !== null) {
    const clean = stripTags(match[2]);
    if (clean.length >= 20) {
      paragraphs.push(clean);
    }
  }

  const content =
    paragraphs.length > 0
      ? paragraphs.join('\n\n')
      : stripTags(targetHtml).slice(0, 15000);

  if (!content || content.length < 20) {
    throw new Error('Không trích xuất được nội dung văn bản từ đường dẫn này.');
  }

  return {
    title: rawTitle || parsedUrl.hostname,
    content,
    source: parsedUrl.hostname,
  };
}
