import { useState } from 'react';
import { BookOpen, Download, Library, Plus, Puzzle, Volume2, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { AppView } from '../types/reader';

interface TopNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenAddModal: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; shortLabel: string; icon: typeof BookOpen }> = [
  { id: 'reader', label: 'Trình đọc', shortLabel: 'Đọc', icon: BookOpen },
  { id: 'library', label: 'Thư viện', shortLabel: 'Thư viện', icon: Library },
  { id: 'dictionary', label: 'Từ điển phát âm', shortLabel: 'Từ điển', icon: Volume2 },
  { id: 'extension', label: 'Extension & Portable', shortLabel: 'Portable', icon: Puzzle },
];

export function TopNav({ activeView, onSelectView, onOpenAddModal }: TopNavProps) {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      <header className="md:sticky md:top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onSelectView('reader')}
              className="text-lg font-bold tracking-tight text-teal-800 dark:text-teal-400 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
            >
              @Voice VN
            </button>
            {!isOnline && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Ngoại tuyến</span>
              </span>
            )}
          </div>

          {/* Zone 2: Clean single-line text navigation links */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-teal-600 ${
                    isActive
                      ? 'border-teal-700 dark:border-teal-400 text-teal-800 dark:text-teal-300 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary action + PWA Install when available */}
          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Cài app Offline</span>
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 rounded-lg whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cài Offline</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Thêm bài đọc</span>
            </button>
          </div>
        </div>

        {/* Mobile compact navigation strip */}
        <nav
          aria-label="Điều hướng di động"
          className="md:hidden grid grid-cols-4 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`flex items-center justify-center gap-1.5 min-h-[44px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'text-teal-700 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/50'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Cài đặt ứng dụng Offline trên iPhone / iPad
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              1. Nhấn nút <strong>Chia sẻ (Share)</strong> trên thanh công cụ Safari.
              <br />
              2. Chọn <strong>Thêm vào Màn hình chính (Add to Home Screen)</strong> để mở đọc mọi lúc không cần WiFi.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
