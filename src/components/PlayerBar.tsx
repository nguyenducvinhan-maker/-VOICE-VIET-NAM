import {
  Loader2,
  Pause,
  Pencil,
  Play,
  Save,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Timer,
} from 'lucide-react';
import { resolveActiveVoiceDisplay } from '../data/voices';
import type { SleepTimerMode } from '../hooks/useSpeechEngine';
import type { ClonedVoiceProfile, ReaderPreferences } from '../types/reader';
import { formatDuration } from '../utils/textProcessor';

interface PlayerBarProps {
  articleTitle: string;
  currentSentenceIndex: number;
  totalSentences: number;
  isPlaying: boolean;
  isPaused: boolean;
  isLoadingAudio: boolean;
  preferences: ReaderPreferences;
  clonedVoices: ClonedVoiceProfile[];
  sleepMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  showEditControl?: boolean;
  isEditing?: boolean;
  onStartEdit?: () => void;
  onSaveEdit?: () => void;
  onTogglePlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
  onCycleSpeed: () => void;
  onToggleAutoScroll: () => void;
  onOpenMobileControls?: () => void;
  onSeekSentence: (index: number) => void;
}

export function PlayerBar({
  articleTitle,
  currentSentenceIndex,
  totalSentences,
  isPlaying,
  isPaused,
  isLoadingAudio,
  preferences,
  clonedVoices,
  sleepMode,
  sleepRemainingSec,
  showEditControl = false,
  isEditing = false,
  onStartEdit,
  onSaveEdit,
  onTogglePlayPause,
  onPrev,
  onNext,
  onStop,
  onCycleSpeed,
  onToggleAutoScroll,
  onOpenMobileControls,
  onSeekSentence,
}: PlayerBarProps) {
  const voice = resolveActiveVoiceDisplay(preferences.voiceId, clonedVoices);
  const progressPct =
    totalSentences > 0
      ? Math.round(((currentSentenceIndex + 1) / totalSentences) * 100)
      : 0;

  return (
    <div
      role="region"
      aria-label="Trình điều khiển phát âm thanh"
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md"
    >
      {/* Interactive sentence progress bar */}
      <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 relative">
        <div
          className="h-full bg-teal-700 dark:bg-teal-400 transition-[width] duration-200"
          style={{ width: `${progressPct}%` }}
        />
        {totalSentences > 1 && (
          <input
            type="range"
            aria-label="Vị trí câu đang đọc"
            min={0}
            max={totalSentences - 1}
            value={currentSentenceIndex}
            onChange={(e) => onSeekSentence(Number(e.target.value))}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        )}
      </div>

      <div className="max-w-[1440px] mx-auto px-2 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Track metadata */}
        <div className="min-w-0 flex-1 flex flex-col justify-center">
          <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {articleTitle || 'Chưa chọn bài đọc'}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
            <span className="hidden sm:inline truncate">{voice.name}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="whitespace-nowrap shrink-0">
              Câu {totalSentences > 0 ? currentSentenceIndex + 1 : 0}/{totalSentences}
            </span>
            {sleepRemainingSec !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 font-medium whitespace-nowrap">
                  <Timer className="w-3 h-3" aria-hidden="true" />
                  {formatDuration(sleepRemainingSec)}
                </span>
              </>
            )}
            {sleepMode === 'end-of-article' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 dark:text-teal-300 font-medium whitespace-nowrap">
                  Tắt khi hết bài
                </span>
              </>
            )}
          </div>
        </div>

        {/* Main playback controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            disabled={totalSentences === 0 || currentSentenceIndex === 0}
            aria-label="Câu trước"
            className="hidden sm:flex min-w-[40px] min-h-[40px] items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <SkipBack className="w-4 h-4" aria-hidden="true" />
          </button>

          {showEditControl &&
            (isEditing ? (
              <button
                key="save-edit-btn"
                type="button"
                onClick={onSaveEdit}
                aria-label="Lưu văn bản"
                title="Lưu nội dung đã chỉnh sửa vào thư viện"
                className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 flex items-center justify-center gap-1 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lưu</span>
              </button>
            ) : (
              <button
                key="start-edit-btn"
                type="button"
                data-edit-trigger="true"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onStartEdit}
                aria-label="Sửa bài đọc"
                title="Sửa văn bản tại đoạn đang chọn hoặc đang đọc"
                className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 flex items-center justify-center gap-1 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sửa</span>
              </button>
            ))}

          <button
            type="button"
            onClick={onTogglePlayPause}
            disabled={totalSentences === 0}
            aria-label={isPlaying && !isPaused ? 'Tạm dừng' : isPaused ? 'Tiếp tục đọc' : 'Phát'}
            className="min-w-[38px] min-h-[36px] sm:min-h-[44px] px-2 sm:px-4 flex items-center justify-center gap-1 sm:gap-1.5 rounded-full bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white font-medium text-xs sm:text-sm disabled:opacity-40 transition-colors shrink-0"
          >
            {isLoadingAudio && !isPaused ? (
              <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" aria-hidden="true" />
            ) : isPlaying && !isPaused ? (
              <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">
              {isPlaying && !isPaused ? 'Tạm dừng' : isPaused ? 'Tiếp tục' : 'Đọc'}
            </span>
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={totalSentences === 0 || currentSentenceIndex >= totalSentences - 1}
            aria-label="Câu tiếp theo"
            className="hidden sm:flex min-w-[40px] min-h-[40px] items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <SkipForward className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!isPlaying && !isPaused}
            aria-label="Dừng đọc"
            title="Dừng đọc"
            className="flex min-w-[32px] sm:min-w-[40px] sm:px-2.5 min-h-[36px] sm:min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 disabled:opacity-40 transition-colors text-xs font-medium shrink-0"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline whitespace-nowrap">Dừng</span>
          </button>
        </div>

        {/* Quick utilities */}
        <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onCycleSpeed}
            aria-label="Đổi tốc độ đọc"
            className="min-h-[36px] px-1.5 sm:px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums whitespace-nowrap"
          >
            {preferences.rate.toFixed(2).replace(/\.00$/, '.0')}x
          </button>

          <button
            type="button"
            onClick={onToggleAutoScroll}
            className={`hidden md:inline-flex min-h-[36px] px-3 items-center rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              preferences.autoScroll
                ? 'border-teal-600/40 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Cuộn tự động
          </button>

          {onOpenMobileControls && (
            <button
              type="button"
              onClick={onOpenMobileControls}
              aria-label="Mở bảng giọng đọc và cài đặt"
              className="lg:hidden min-w-[34px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
