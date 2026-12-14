import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderArchive,
  Laptop,
  Loader2,
  MousePointerClick,
  Pause,
  Play,
  Smartphone,
  Square,
  X,
} from 'lucide-react';
import { VIETNAMESE_VOICES } from '../data/voices';
import type { ClonedVoiceProfile, ReaderPreferences, VoiceId } from '../types/reader';
import { buildMobileOnlineUrl, DEFAULT_SHARED_WEB_APP_URL } from '../utils/appLinks';

interface ExtensionFile {
  name: string;
  language: string;
  content: string;
}

interface BinaryAsset {
  name: string;
  base64: string;
}

interface ExtensionViewProps {
  preferences: ReaderPreferences;
  clonedVoices: ClonedVoiceProfile[];
  isPlaying: boolean;
  isPaused: boolean;
  onUpdatePreferences: (patch: Partial<ReaderPreferences>) => void;
  onSpeakSnippet: (text: string, overrideVoiceId?: VoiceId) => void;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onImportSnippetToReader: (title: string, text: string) => void;
}

const SANDBOX_PARAGRAPHS = [
  'Vịnh Hạ Long thuộc tỉnh Quảng Ninh là một trong những kỳ quan thiên nhiên nổi tiếng bậc nhất của Việt Nam, nơi hàng nghìn đảo đá vôi kỳ vĩ vươn mình giữa làn nước xanh ngọc bích.',
  'Khi cài đặt Extension @Voice VN trên trình duyệt Chrome hoặc Edge, bạn chỉ cần quét chuột bôi đen bất kỳ đoạn tin tức, truyện chữ hay tài liệu tiếng Anh, tiếng Việt nào và bấm Đọc tiếng Việt.',
  'Tiện ích hỗ trợ chuyển đổi tức thì giữa 14 giọng đọc (8 Tiếng Việt + 6 Tiếng Anh: Anh Mỹ, Anh Anh, Bé Trai, Bé Gái), điều chỉnh tốc độ linh hoạt từ 0.6x đến 2.5x, hẹn giờ tắt và đồng bộ thẳng vào thư viện đọc chính.',
  'Good afternoon! With @Voice VN, you can listen seamlessly to both American and British English articles using Emily, Ryan, Charlotte, Oliver, Leo, or Lily — even completely offline.',
];

export function ExtensionView({
  preferences,
  clonedVoices,
  isPlaying,
  isPaused,
  onUpdatePreferences,
  onSpeakSnippet,
  onTogglePlayPause,
  onStop,
  onImportSnippetToReader,
}: ExtensionViewProps) {
  const [files, setFiles] = useState<ExtensionFile[]>([]);
  const [binaryAssets, setBinaryAssets] = useState<BinaryAsset[]>([]);
  const [activeFile, setActiveFile] = useState<string>('manifest.json');
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [isDownloadingPortable, setIsDownloadingPortable] = useState(false);
  const [portableMsg, setPortableMsg] = useState<string | null>(null);
  const [cloudAppUrl, setCloudAppUrl] = useState<string>(DEFAULT_SHARED_WEB_APP_URL);
  const [mobileOnlineUrl, setMobileOnlineUrl] = useState<string>(() =>
    buildMobileOnlineUrl(DEFAULT_SHARED_WEB_APP_URL)
  );
  const [copiedMobileLink, setCopiedMobileLink] = useState(false);

  // Sandbox floating selection button & mini-player state
  const sandboxRef = useRef<HTMLDivElement | null>(null);
  const [selButton, setSelButton] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);
  const [miniPlayerText, setMiniPlayerText] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/extension/files')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.files)) {
          setFiles(data.files);
        }
        if (Array.isArray(data.binaryAssets)) {
          setBinaryAssets(data.binaryAssets);
        }
        if (typeof data.origin === 'string' && data.origin) {
          setCloudAppUrl(data.origin);
          setMobileOnlineUrl(buildMobileOnlineUrl(data.origin));
        }
      })
      .catch(() => {});

    fetch('/api/portable/info')
      .then((r) => r.json())
      .then((info) => {
        if (typeof info?.cloudAppUrl === 'string' && info.cloudAppUrl) {
          setCloudAppUrl(info.cloudAppUrl);
          setMobileOnlineUrl(
            typeof info.mobileOnlineUrl === 'string' && info.mobileOnlineUrl
              ? info.mobileOnlineUrl
              : buildMobileOnlineUrl(info.cloudAppUrl)
          );
        }
      })
      .catch(() => {});
  }, []);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadZip = async () => {
    setIsDownloading(true);
    setDownloadMsg(null);
    try {
      let zipBlob: Blob | null = null;

      // 1. Try server-generated JSZip archive and verify PK\x03\x04 signature
      try {
        const res = await fetch('/api/extension/download', { cache: 'no-store' });
        if (res.ok) {
          const buf = new Uint8Array(await res.arrayBuffer());
          if (buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
            zipBlob = new Blob([buf.buffer as ArrayBuffer], { type: 'application/zip' });
          }
        }
      } catch {
        // Fall through to in-browser JSZip generation
      }

      // 2. Client-side JSZip fallback if proxy/network altered direct download
      if (!zipBlob) {
        let sourceFiles = files;
        let sourceAssets = binaryAssets;
        if (!sourceFiles.length) {
          const res = await fetch('/api/extension/files', { cache: 'no-store' });
          const data = await res.json();
          sourceFiles = data.files || [];
          sourceAssets = data.binaryAssets || [];
        }

        if (!sourceFiles.length) {
          throw new Error('Không tải được dữ liệu mã nguồn Extension.');
        }

        const zip = new JSZip();
        for (const f of sourceFiles) {
          zip.file(f.name, f.content, { createFolders: true });
        }
        for (const asset of sourceAssets) {
          zip.file(asset.name, asset.base64, { base64: true, createFolders: true });
        }
        zipBlob = await zip.generateAsync({
          type: 'blob',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
          platform: 'DOS',
        });
      }

      // Verify blob is parseable as a valid ZIP before saving
      await JSZip.loadAsync(zipBlob);
      triggerBlobDownload(zipBlob, 'voice-vn-reader-extension.zip');
      const kb = Math.max(1, Math.round(zipBlob.size / 1024));
      setDownloadMsg(`Đã tạo và tải xuống voice-vn-reader-extension.zip (${kb} KB).`);
    } catch (err) {
      setDownloadMsg(
        err instanceof Error
          ? err.message
          : 'Không thể tải tệp ZIP. Vui lòng thử bấm "Mở link tải trực tiếp".'
      );
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDownloadPortable = async () => {
    setIsDownloadingPortable(true);
    setPortableMsg('Đang đóng gói bản Portable cho máy tính PC...');
    try {
      const res = await fetch('/api/portable/download', { cache: 'no-store' });
      if (!res.ok) {
        let errText = 'Không tạo được gói Portable PC.';
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) errText = data.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(errText);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        throw new Error('Gói Portable ZIP trả về không hợp lệ.');
      }
      const zipBlob = new Blob([buf.buffer as ArrayBuffer], { type: 'application/zip' });
      await JSZip.loadAsync(zipBlob);
      triggerBlobDownload(zipBlob, 'VoiceVN-Portable.zip');
      const mb = (zipBlob.size / (1024 * 1024)).toFixed(2);
      setPortableMsg(`Đã tạo và tải xuống VoiceVN-Portable.zip (${mb} MB).`);
    } catch (err) {
      setPortableMsg(
        err instanceof Error
          ? err.message
          : 'Không tải được gói Portable. Vui lòng dùng link tải trực tiếp bên dưới.'
      );
    } finally {
      setIsDownloadingPortable(false);
    }
  };

  const handleSandboxMouseUp = () => {
    window.setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? '';
      if (text.length >= 2 && sel && sel.rangeCount > 0 && sandboxRef.current) {
        const range = sel.getRangeAt(0);
        if (!sandboxRef.current.contains(range.commonAncestorContainer)) {
          setSelButton(null);
          return;
        }
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          setSelButton({
            text,
            top: Math.max(70, rect.top - 44),
            left: Math.min(window.innerWidth - 180, Math.max(16, rect.left)),
          });
          return;
        }
      }
      setSelButton(null);
    }, 20);
  };

  const launchMiniPlayerWithText = (text: string) => {
    setMiniPlayerText(text);
    setSelButton(null);
    onSpeakSnippet(text);
  };

  const selectedFileObj = files.find((f) => f.name === activeFile) ?? files[0];

  const copyTextSafely = async (text: string, focusInput?: HTMLInputElement | null) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      if (focusInput) {
        focusInput.focus();
        focusInput.select();
        focusInput.setSelectionRange(0, text.length);
        try {
          if (document.execCommand('copy')) return true;
        } catch {
          // ignore
        }
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      return ok;
    }
  };

  const handleCopyCode = async () => {
    if (!selectedFileObj) return;
    await copyTextSafely(selectedFileObj.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-28 space-y-8">
      {/* Portable PC App Download Section */}
      <section
        aria-labelledby="portable-pc-heading"
        className="border border-teal-700/25 dark:border-teal-500/30 rounded-2xl bg-gradient-to-br from-teal-50/70 via-white to-white dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900 p-6 sm:p-8"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300 mb-2">
              <Laptop className="w-4 h-4" aria-hidden="true" />
              <span>BẢN PORTABLE CHO MÁY TÍNH PC (WINDOWS / MACOS / LINUX)</span>
            </div>
            <h1
              id="portable-pc-heading"
              className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]"
            >
              Đóng gói @Voice VN Portable — Copy sang máy khác dùng trực tiếp
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              Đóng gói trọn bộ Trình Đọc Văn Bản Tiếng Việt bản mới nhất gồm chỉnh sửa nội dung trực tiếp khi quét chọn, 14 giọng đọc Việt &amp; Anh, đọc PDF/Word/PRC, máy chủ chạy cục bộ không cần cài Node.js, thư mục lưu dữ liệu riêng <code className="text-xs font-semibold text-teal-800 dark:text-teal-300">data/</code>, kèm sẵn gói Extension v1.8.0 và đồng bộ tới <code className="text-xs font-semibold text-teal-800 dark:text-teal-300 break-all">{cloudAppUrl}</code>.
            </p>
          </div>

          <div className="flex flex-col gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPortable}
              disabled={isDownloadingPortable}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isDownloadingPortable ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <FolderArchive className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Tải bản Portable PC (.ZIP)</span>
            </button>

            <a
              href="/api/portable/download"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline py-1"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mở link tải trực tiếp VoiceVN-Portable.zip</span>
            </a>

            {portableMsg && (
              <p className="text-xs text-teal-800 dark:text-teal-300 text-center max-w-[270px]">
                {portableMsg}
              </p>
            )}
          </div>
        </div>

        <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-5">
          {[
            {
              step: '01. Giải nén 1 thư mục duy nhất',
              detail: 'Giải nén VoiceVN-Portable.zip vào ổ đĩa hoặc USB. Không cần cài đặt bất kỳ phần mềm hay môi trường lập trình nào.',
            },
            {
              step: '02. Nhấp đúp chạy trực tiếp',
              detail: 'Trên Windows 10/11 mở file Chay-VoiceVN-Windows.bat (hoặc Chay-VoiceVN-MacOS.command trên Mac) để mở cửa sổ app độc lập.',
            },
            {
              step: '03. Copy sang PC khác dùng tiếp',
              detail: 'Thư viện sách PDF, gói giọng Clone Offline và cài đặt nằm gọn trong thư mục data/ — chép cả thư mục sang máy khác là dùng ngay.',
            },
          ].map((item) => (
            <div key={item.step} className="space-y-1">
              <div className="text-sm font-bold text-teal-800 dark:text-teal-300">
                {item.step}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Mobile Online Auto-Mode Web App Link Card */}
      <section
        aria-labelledby="mobile-online-link-heading"
        className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-7 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300 mb-1.5">
              <Smartphone className="w-4 h-4" aria-hidden="true" />
              <span>WEB APP TRÊN ĐIỆN THOẠI (CHẾ ĐỘ ONLINE TỰ ĐỘNG)</span>
            </div>
            <h2
              id="mobile-online-link-heading"
              className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]"
            >
              Mở @Voice VN trên điện thoại với chế độ đọc Online tự động
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
              Truy cập đường link dưới đây trên Safari (iPhone) hoặc Chrome (Android) để hệ thống tự động bật giọng đọc Online AI Gemini khi có mạng (tự chuyển dự phòng Offline nếu mất kết nối) và hỗ trợ thêm vào Màn hình chính.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const inputEl = document.getElementById(
                  'mobile-online-url-input'
                ) as HTMLInputElement | null;
                const copiedOk = await copyTextSafely(mobileOnlineUrl, inputEl);
                if (copiedOk || inputEl) {
                  setCopiedMobileLink(true);
                  window.setTimeout(() => setCopiedMobileLink(false), 1800);
                }
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              {copiedMobileLink ? (
                <>
                  <Check className="w-4 h-4 text-teal-600" aria-hidden="true" />
                  <span>Đã chép link</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Sao chép link điện thoại</span>
                </>
              )}
            </button>

            <a
              href={mobileOnlineUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>Mở Web App Online</span>
            </a>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <label htmlFor="mobile-online-url-input" className="sr-only">
            Đường link Web App cho điện thoại chế độ Online tự động
          </label>
          <input
            id="mobile-online-url-input"
            type="text"
            readOnly
            value={mobileOnlineUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full min-w-0 bg-transparent text-xs sm:text-sm font-mono text-teal-800 dark:text-teal-300 focus:outline-none select-all"
          />
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
            Tự bật AI Online trên điện thoại
          </span>
        </div>
      </section>

      {/* Hero Download & Setup Section */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Extension trình duyệt @Voice VN (Chrome / Edge / Cốc Cốc)
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              Quét chuột chọn bất kỳ đoạn văn bản nào hoặc đọc toàn bài báo với 14 giọng đọc (8 Tiếng Việt + 6 Tiếng Anh: Emily &amp; Ryan Anh Mỹ, Charlotte &amp; Oliver Anh Anh, Leo Bé Trai Mỹ, Lily Bé Gái Mỹ). Bản v1.8.0 hỗ trợ đầy đủ cả Offline en-US / en-GB, khóa cố định giọng đọc suốt đoạn chọn và mở đồng bộ về Web App mới nhất.
            </p>
          </div>

          <div className="flex flex-col gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={isDownloading}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isDownloading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Tải về Extension (.ZIP)</span>
            </button>

            <a
              href="/api/extension/download"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline py-1"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mở link tải trực tiếp (nếu trình duyệt chặn popup tải)</span>
            </a>

            {downloadMsg && (
              <p className="text-xs text-teal-800 dark:text-teal-300 text-center max-w-[260px]">
                {downloadMsg}
              </p>
            )}
          </div>
        </div>

        {/* 4-step Vietnamese Install Guide */}
        <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              step: '01. Tải & Giải nén',
              detail: 'Nhấn nút tải về tệp .zip và giải nén thành một thư mục trên máy tính.',
            },
            {
              step: '02. Mở Quản lý tiện ích',
              detail: 'Truy cập chrome://extensions (hoặc edge://extensions) trên trình duyệt.',
            },
            {
              step: '03. Bật Developer Mode',
              detail: 'Gạt công tắc Chế độ dành cho nhà phát triển ở góc trên bên phải.',
            },
            {
              step: '04. Tải & Cập nhật',
              detail: 'Chọn Load unpacked trỏ vào thư mục vừa giải nén (hoặc bấm Reload ↻ rồi nhấn F5 tải lại trang báo).',
            },
          ].map((item) => (
            <div key={item.step} className="space-y-1">
              <div className="text-sm font-bold text-teal-800 dark:text-teal-300">
                {item.step}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Live Extension Sandbox */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        <div
          ref={sandboxRef}
          onMouseUp={handleSandboxMouseUp}
          data-testid="extension-sandbox"
          className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 relative"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MousePointerClick className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>Thử nghiệm Extension trực tiếp: Quét chuột chọn đoạn dưới đây</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Dùng chuột bôi đen một câu bất kỳ bên dưới để thấy nút đọc nổi của Extension hoạt động.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => launchMiniPlayerWithText(SANDBOX_PARAGRAPHS[0])}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 whitespace-nowrap"
              >
                Thử đọc đoạn 1
              </button>
              <button
                type="button"
                onClick={() => launchMiniPlayerWithText(SANDBOX_PARAGRAPHS[3])}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Thử Tiếng Anh
              </button>
            </div>
          </div>

          {selButton && (
            <button
              type="button"
              style={{ top: selButton.top, left: selButton.left }}
              onClick={() => launchMiniPlayerWithText(selButton.text)}
              className="fixed z-40 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shadow-lg"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Đọc tiếng Việt</span>
            </button>
          )}

          <article className="font-reader-serif text-base sm:text-lg leading-relaxed text-slate-800 dark:text-slate-200 select-text">
            {SANDBOX_PARAGRAPHS.map((para, i) => (
              <p key={i} className="mb-4 last:mb-0">
                {para}
              </p>
            ))}
          </article>
        </div>

        {/* Simulated Extension Mini-Player Preview */}
        <aside
          aria-label="Mô phỏng trình phát nổi của Extension"
          className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-teal-800 dark:text-teal-300">
                Mini-Player của Extension
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Đổi nhanh {VIETNAMESE_VOICES.length} giọng & tốc độ
              </div>
            </div>
            {miniPlayerText && (
              <button
                type="button"
                onClick={() => {
                  onStop();
                  setMiniPlayerText(null);
                }}
                aria-label="Đóng trình phát mô phỏng"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300 min-h-[92px] leading-relaxed">
            {miniPlayerText ||
              'Chưa chọn đoạn nào. Hãy bôi đen văn bản ở khung bên trái hoặc bấm "Thử đọc đoạn 1 ngay".'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!miniPlayerText}
              onClick={() => {
                if (!miniPlayerText) return;
                if (isPlaying || isPaused) onTogglePlayPause();
                else onSpeakSnippet(miniPlayerText);
              }}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              {isPlaying && !isPaused ? (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tạm dừng</span>
                </>
              ) : isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tiếp tục</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Phát đoạn chọn</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!isPlaying && !isPaused}
              onClick={onStop}
              aria-label="Dừng phát"
              className="min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dừng</span>
            </button>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label
                htmlFor="ext-voice-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Chọn 1 trong {VIETNAMESE_VOICES.length} giọng đọc
              </label>
              <select
                id="ext-voice-select"
                value={preferences.voiceId}
                onChange={(e) => {
                  const newVoice = e.target.value as VoiceId;
                  const profile = VIETNAMESE_VOICES.find((v) => v.id === newVoice);
                  onUpdatePreferences({
                    voiceId: newVoice,
                    ...(profile?.preferredOfflineModelId
                      ? { offlineModelId: profile.preferredOfflineModelId }
                      : {}),
                  });
                  if (miniPlayerText) {
                    onSpeakSnippet(miniPlayerText, newVoice);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              >
                {clonedVoices.length > 0 && (
                  <optgroup label="Giọng Clone Offline">
                    {clonedVoices.map((cv) => (
                      <option key={cv.id} value={cv.id}>
                        {cv.name} (Clone Offline)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Tiếng Việt (8 giọng)">
                  {VIETNAMESE_VOICES.filter((v) => v.lang === 'vi-VN').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.regionLabel})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Tiếng Anh (6 giọng)">
                  {VIETNAMESE_VOICES.filter((v) => v.lang !== 'vi-VN').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.regionLabel})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="ext-rate-range" className="text-slate-600 dark:text-slate-400">
                  Tốc độ
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {preferences.rate.toFixed(2).replace(/\.00$/, '.0')}x
                </span>
              </div>
              <input
                id="ext-rate-range"
                type="range"
                min={0.6}
                max={2.5}
                step={0.05}
                value={preferences.rate}
                onChange={(e) => onUpdatePreferences({ rate: Number(e.target.value) })}
                className="w-full accent-teal-700"
              />
            </div>

            {miniPlayerText && (
              <button
                type="button"
                onClick={() =>
                  onImportSnippetToReader('Đoạn trích từ Extension', miniPlayerText)
                }
                className="w-full py-2 rounded-xl border border-teal-700 text-teal-800 dark:text-teal-300 text-xs font-semibold hover:bg-teal-50 dark:hover:bg-teal-950/40"
              >
                Lưu đoạn này vào Trình đọc chính
              </button>
            )}
          </div>
        </aside>
      </section>

      {/* Extension Source Files Inspector */}
      {files.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <FileCode2 className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <span>Mã nguồn gói Extension Manifest V3</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {files.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  onClick={() => setActiveFile(f.name)}
                  className={`px-3 py-1 rounded-lg text-xs font-mono transition-colors ${
                    activeFile === f.name
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {f.name}
                </button>
              ))}
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 text-slate-700 dark:text-slate-200"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-600" aria-hidden="true" />
                    <span>Đã chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sao chép</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <pre className="p-5 text-xs font-mono text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 overflow-x-auto max-h-80 leading-relaxed">
            <code>{selectedFileObj?.content}</code>
          </pre>
        </section>
      )}
    </main>
  );
}
