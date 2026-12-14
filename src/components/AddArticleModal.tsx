import { useState, type ChangeEvent, type FormEvent } from 'react';
import { FileText, Globe, Loader2, Upload, X } from 'lucide-react';
import type { Article } from '../types/reader';
import { parseDocumentFile } from '../utils/documentParser';

interface AddArticleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddArticle: (
    data: Pick<Article, 'title' | 'source' | 'category' | 'content'>,
    playImmediately: boolean
  ) => void;
}

type ImportTab = 'paste' | 'url' | 'file';

export function AddArticleModal({ isOpen, onClose, onAddArticle }: AddArticleModalProps) {
  const [tab, setTab] = useState<ImportTab>('paste');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('Văn bản cá nhân');
  const [category, setCategory] = useState<Article['category']>('Tài liệu');
  const [content, setContent] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [parsingStatus, setParsingStatus] = useState('Đang phân tích tệp tài liệu...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const resetForm = () => {
    setTitle('');
    setSource('Văn bản cá nhân');
    setCategory('Tài liệu');
    setContent('');
    setUrlInput('');
    setErrorMsg(null);
  };

  const handleSubmit = (e: FormEvent, playImmediately: boolean) => {
    e.preventDefault();
    if (!content.trim()) {
      setErrorMsg('Vui lòng nhập hoặc tải nội dung văn bản tiếng Việt.');
      return;
    }
    const finalTitle =
      title.trim() || content.trim().split(/\s+/).slice(0, 8).join(' ') + '...';
    onAddArticle(
      {
        title: finalTitle,
        source: source.trim() || 'Văn bản cá nhân',
        category,
        content: content.trim(),
      },
      playImmediately
    );
    resetForm();
    onClose();
  };

  const handleExtractUrl = async () => {
    if (!urlInput.trim()) {
      setErrorMsg('Vui lòng nhập đường dẫn bài viết.');
      return;
    }
    setErrorMsg(null);
    setIsExtracting(true);
    try {
      const res = await fetch('/api/extract-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tải bài viết từ URL này.');
      }
      setTitle(data.title || '');
      setSource(data.source || 'Trang web');
      setCategory('Tin tức');
      setContent(data.content || '');
      setTab('paste');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi trích xuất URL.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setParsingStatus('Đang phân tích tệp tài liệu...');
    setIsParsingFile(true);
    try {
      const parsed = await parseDocumentFile(file, (status) => {
        setParsingStatus(status);
      });
      if (!parsed.content.trim()) {
        setErrorMsg('Tệp không chứa nội dung văn bản hợp lệ hoặc không trích xuất được chữ.');
        return;
      }
      setTitle(parsed.title);
      setSource(`Tệp ${file.name}`);
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) setCategory('Tài liệu');
      else if (lower.endsWith('.docx') || lower.endsWith('.prc') || lower.endsWith('.mobi')) {
        setCategory('Văn học');
      }
      setContent(parsed.content);
      setTab('paste');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? 'Lỗi đọc tệp: ' + err.message
          : 'Không đọc được định dạng tệp đã chọn. Vui lòng kiểm tra lại.'
      );
    } finally {
      setIsParsingFile(false);
      e.target.value = '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-article-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-slate-950/50 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <h2
            id="add-article-title"
            className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug"
          >
            Thêm nội dung vào danh sách đọc
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại thêm bài"
            className="min-w-[40px] min-h-[40px] shrink-0 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Mode selector tabs */}
        <div className="px-4 sm:px-6 pt-3 sm:pt-4 shrink-0">
          <div
            role="tablist"
            aria-label="Cách thêm bài đọc"
            className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'paste'}
              onClick={() => setTab('paste')}
              className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 px-1.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium leading-tight text-center transition-colors ${
                tab === 'paste'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Dán văn bản</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'url'}
              onClick={() => setTab('url')}
              className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 px-1.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium leading-tight text-center transition-colors ${
                tab === 'url'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden truncate max-w-full">Từ URL</span>
              <span className="hidden sm:inline whitespace-nowrap">Nhập từ URL</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'file'}
              onClick={() => setTab('file')}
              className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 px-1.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium leading-tight text-center transition-colors ${
                tab === 'file'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="sm:hidden truncate max-w-full">Nhập Tệp</span>
              <span className="hidden sm:inline whitespace-nowrap">Nhập Tệp (PDF/Word/PRC)</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0">
          {errorMsg && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {tab === 'url' && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="url-extract-input"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Địa chỉ bài báo hoặc trang web tiếng Việt
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="url-extract-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://vnexpress.net/..."
                    className="w-full sm:flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleExtractUrl}
                    disabled={isExtracting}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
                  >
                    {isExtracting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>Trích xuất nội dung</span>
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Hệ thống sẽ lọc bỏ thanh điều hướng, quảng cáo và giữ lại phần nội dung chính của bài báo để đọc.
              </p>
            </div>
          )}

          {tab === 'file' && (
            <div className="space-y-4">
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 sm:p-8 text-center cursor-pointer hover:border-teal-600 transition-colors relative">
                {isParsingFile ? (
                  <div className="flex flex-col items-center py-4">
                    <Loader2 className="w-8 h-8 text-teal-700 animate-spin mb-2" aria-hidden="true" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {parsingStatus}
                    </span>
                  </div>
                ) : (
                  <>
                    <Upload className="w-8 h-8 text-teal-700 dark:text-teal-400 mb-2" aria-hidden="true" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Tải lên sách PDF, Word (.docx), PRC, Hình ảnh, TXT, SRT
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                      Hỗ trợ sách PDF (cả PDF chữ và PDF quét OCR), Word, PRC/MOBI, ảnh chụp văn bản và phụ đề. Tự động trích xuất để lưu vào thư viện.
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept=".pdf,.docx,.prc,.mobi,.txt,.md,.html,.htm,.srt,.png,.jpg,.jpeg,.webp"
                  onChange={handleFileChange}
                  disabled={isParsingFile}
                  className="sr-only"
                />
              </label>
            </div>
          )}

          {tab === 'paste' && (
            <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="article-title-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Tiêu đề bài đọc
                  </label>
                  <input
                    id="article-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ví dụ: Tên sách PRC, tài liệu Word hoặc tên bài viết"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="article-cat-select"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Phân loại
                  </label>
                  <select
                    id="article-cat-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Article['category'])}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="Tài liệu">Tài liệu</option>
                    <option value="Tin tức">Tin tức</option>
                    <option value="Văn học">Văn học</option>
                    <option value="Công nghệ">Công nghệ</option>
                    <option value="Kỹ năng">Kỹ năng</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="article-content-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nội dung tiếng Việt
                </label>
                <textarea
                  id="article-content-input"
                  rows={6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Dán đoạn văn bản tiếng Việt hoặc nội dung từ tệp đã tải lên tại đây..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-teal-700 text-teal-800 dark:text-teal-300 text-sm font-semibold hover:bg-teal-50 dark:hover:bg-teal-950/50 whitespace-nowrap"
                >
                  Lưu vào thư viện
                </button>
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e, true)}
                  className="col-span-2 sm:col-span-1 min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold whitespace-nowrap"
                >
                  Lưu và đọc ngay
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
