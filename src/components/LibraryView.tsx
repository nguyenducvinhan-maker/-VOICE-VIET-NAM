import { useMemo, useState } from 'react';
import { CheckCircle2, Heart, Play, Plus, Search, Trash2 } from 'lucide-react';
import type { Article } from '../types/reader';
import {
  countWords,
  estimateReadingSeconds,
  formatDuration,
  splitIntoSentences,
} from '../utils/textProcessor';

interface LibraryViewProps {
  articles: Article[];
  activeArticleId: string;
  rate: number;
  onOpenArticle: (id: string, autoPlay: boolean) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteArticle: (id: string) => void;
  onOpenAddModal: () => void;
}

type LibraryFilter = 'all' | 'favorites' | 'reading' | 'completed';

export function LibraryView({
  articles,
  activeArticleId,
  rate,
  onOpenArticle,
  onToggleFavorite,
  onDeleteArticle,
  onOpenAddModal,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((art) => {
      if (filter === 'favorites' && !art.isFavorite) return false;
      if (filter === 'reading' && (art.isCompleted || art.currentSentenceIndex === 0)) {
        return false;
      }
      if (filter === 'completed' && !art.isCompleted) return false;
      if (!q) return true;
      return (
        art.title.toLowerCase().includes(q) ||
        art.source.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q)
      );
    });
  }, [articles, filter, search]);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-28">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            Thư viện & Danh sách đọc
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Lưu trữ bài báo, tài liệu và tiếp tục nghe ngay tại câu bạn đang đọc dở.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Nhập bài mới</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'favorites', label: 'Yêu thích' },
              { id: 'reading', label: 'Đang nghe dở' },
              { id: 'completed', label: 'Đã nghe xong' },
            ] as Array<{ id: LibraryFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-72">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tiêu đề hoặc nguồn..."
            aria-label="Tìm kiếm trong thư viện"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Articles List */}
      <div className="mt-6 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {filtered.map((art) => {
          const words = countWords(art.content);
          const totalSentences = splitIntoSentences(art.content).length;
          const pct =
            art.isCompleted
              ? 100
              : totalSentences > 0 && art.currentSentenceIndex > 0
                ? Math.round(((art.currentSentenceIndex + 1) / totalSentences) * 100)
                : 0;
          const isActive = art.id === activeArticleId;

          return (
            <div
              key={art.id}
              className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                isActive ? 'bg-teal-50/50 dark:bg-teal-950/30' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpenArticle(art.id, false)}
                  className="text-left group focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
                >
                  <h2 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors">
                    {art.title}
                  </h2>
                </button>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{art.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>{art.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{words} từ</span>
                  <span aria-hidden="true">·</span>
                  <span>~{formatDuration(estimateReadingSeconds(words, rate))}</span>
                  {pct > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium">
                        {art.isCompleted && (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {pct}% đã nghe
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenArticle(art.id, true)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{art.currentSentenceIndex > 0 ? 'Đọc tiếp' : 'Đọc ngay'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(art.id)}
                  aria-label={`Yêu thích ${art.title}`}
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 transition-colors ${
                    art.isFavorite
                      ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${art.isFavorite ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteArticle(art.id)}
                  disabled={articles.length <= 1}
                  aria-label={`Xóa ${art.title}`}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 transition-colors"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Chưa có bài viết nào trong mục này.
            </p>
            <button
              type="button"
              onClick={onOpenAddModal}
              className="mt-3 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
            >
              Thêm bài đọc đầu tiên
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
