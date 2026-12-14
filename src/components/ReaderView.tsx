import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Download,
  GripVertical,
  HardDriveDownload,
  Heart,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { VIETNAMESE_VOICES } from '../data/voices';
import type { SleepTimerMode } from '../hooks/useSpeechEngine';
import type {
  Article,
  ClonedVoiceProfile,
  OfflinePiperModelId,
  ReaderPreferences,
  SentenceItem,
  VoiceId,
} from '../types/reader';
import {
  OFFLINE_PIPER_MODELS,
  type OfflineDownloadProgress,
} from '../utils/offlineVoiceEngine';
import {
  clampLeftPanelWidth,
  clampRightPanelWidth,
  getDefaultReaderLayoutState,
  normalizeReaderLayoutState,
  READER_LAYOUT_DEFAULTS,
  type ReaderLayoutState,
} from '../utils/readerLayout';
import {
  countWords,
  estimateReadingSeconds,
  formatDuration,
} from '../utils/textProcessor';
import type { ReaderSelectionAnchor } from '../App';

function getSelectionAnchorFromDom(
  readingRoot: HTMLElement,
  articleId: string,
  sel: Selection | null
): ReaderSelectionAnchor | null {
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const selectedText = sel.toString().trim();
  if (!selectedText) return null;
  const range = sel.getRangeAt(0);
  if (!readingRoot.contains(range.startContainer)) return null;

  const startEl =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;

  const sentenceEl = startEl?.closest<HTMLElement>('[data-sentence-index]') ?? null;
  if (sentenceEl && readingRoot.contains(sentenceEl)) {
    const rawIdx = Number(sentenceEl.dataset.sentenceIndex);
    if (!Number.isFinite(rawIdx)) return null;
    const preRange = document.createRange();
    preRange.selectNodeContents(sentenceEl);
    preRange.setEnd(range.startContainer, range.startOffset);
    const offsetInSentence = preRange.toString().length;

    const fullLen = sentenceEl.textContent?.length ?? 0;
    if (offsetInSentence >= fullLen) {
      const nextSentenceEl = readingRoot.querySelector<HTMLElement>(
        `[data-sentence-index="${rawIdx + 1}"]`
      );
      if (nextSentenceEl && range.intersectsNode(nextSentenceEl)) {
        return {
          articleId,
          sentenceIndex: rawIdx + 1,
          offsetInSentence: 0,
          selectedText,
        };
      }
    }

    return {
      articleId,
      sentenceIndex: rawIdx,
      offsetInSentence,
      selectedText,
    };
  }

  const allSentences = Array.from(
    readingRoot.querySelectorAll<HTMLElement>('[data-sentence-index]')
  );
  const firstIntersected = allSentences.find((el) => range.intersectsNode(el));
  if (!firstIntersected) return null;
  const idx = Number(firstIntersected.dataset.sentenceIndex);
  if (!Number.isFinite(idx)) return null;
  return {
    articleId,
    sentenceIndex: idx,
    offsetInSentence: 0,
    selectedText,
  };
}

function scrollTextareaToCaret(textarea: HTMLTextAreaElement, caretOffset: number): number {
  const value = textarea.value;
  const clamped = Math.max(0, Math.min(caretOffset, value.length));
  const computed = window.getComputedStyle(textarea);
  const mirror = document.createElement('div');
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.top = '-9999px';
  mirror.style.left = '-9999px';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.boxSizing = 'border-box';
  mirror.style.borderWidth = '0px';
  mirror.style.width = `${textarea.clientWidth}px`;
  mirror.style.fontFamily = computed.fontFamily;
  mirror.style.fontSize = computed.fontSize;
  mirror.style.fontWeight = computed.fontWeight;
  mirror.style.lineHeight = computed.lineHeight;
  mirror.style.letterSpacing = computed.letterSpacing;
  mirror.style.paddingTop = computed.paddingTop;
  mirror.style.paddingRight = computed.paddingRight;
  mirror.style.paddingBottom = computed.paddingBottom;
  mirror.style.paddingLeft = computed.paddingLeft;

  mirror.textContent = value.slice(0, clamped);
  const marker = document.createElement('span');
  marker.textContent = value.slice(clamped, clamped + 1) || '\u200b';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const markerTop = marker.offsetTop;
  document.body.removeChild(mirror);

  textarea.scrollTop = Math.max(
    0,
    Math.round(markerTop - textarea.clientHeight * 0.35)
  );
  return markerTop;
}

const READER_LAYOUT_STORAGE_KEY = 'voice_vn_reader_layout_v1';

function loadReaderLayoutState(): ReaderLayoutState {
  try {
    const raw = localStorage.getItem(READER_LAYOUT_STORAGE_KEY);
    if (!raw) return getDefaultReaderLayoutState();
    return normalizeReaderLayoutState(JSON.parse(raw));
  } catch {
    return getDefaultReaderLayoutState();
  }
}

interface ReaderViewProps {
  articles: Article[];
  activeArticle: Article;
  sentences: SentenceItem[];
  currentSentenceIndex: number;
  isPlaying: boolean;
  isPaused: boolean;
  isLoadingAudio: boolean;
  previewingVoiceId: VoiceId | null;
  ttsError: string | null;
  preferences: ReaderPreferences;
  clonedVoices: ClonedVoiceProfile[];
  storedOfflineModels: OfflinePiperModelId[];
  offlineDownloadProgress: OfflineDownloadProgress | null;
  downloadingModelId: OfflinePiperModelId | null;
  offlineCacheProgress: { current: number; total: number } | null;
  cachedSentenceCount: number;
  sleepMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  exportProgress: { current: number; total: number } | null;
  exportFormat?: 'wav' | 'mp3' | null;
  mobileControlsOpen: boolean;
  onCloseMobileControls: () => void;
  onSelectArticle: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  isEditing: boolean;
  editInitialCursorOffset: number;
  draftTitle: string;
  draftContent: string;
  editError: string | null;
  saveNotice: string | null;
  onSelectionAnchorChange: (anchor: ReaderSelectionAnchor | null) => void;
  onEditorCursorChange: (offset: number) => void;
  onStartEdit: () => void;
  onDraftTitleChange: (val: string) => void;
  onDraftContentChange: (val: string) => void;
  onCompactDraftBlankLines: () => void;
  onResetDraft: () => void;
  onSaveEdit: (playImmediately?: boolean, overrideCursorOffset?: number) => boolean;
  onCancelEdit: () => void;
  onDismissSaveNotice: () => void;
  onClickSentence: (index: number) => void;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onUpdatePreferences: (patch: Partial<ReaderPreferences>) => void;
  onUpdateFilters: (patch: Partial<ReaderPreferences['filters']>) => void;
  onPreviewVoice: (voiceId: VoiceId) => void;
  onOpenCloneModal: () => void;
  onDeleteClonedVoice: (id: string) => void;
  onDownloadOfflinePack: (modelId: OfflinePiperModelId) => void;
  onDeleteOfflinePack: (modelId: OfflinePiperModelId) => void;
  onCacheArticleOffline: () => void;
  onSpeakSelection: (selectedText: string) => void;
  onAddSelectionToDictionary: (selectedText: string) => void;
  onSetSleepMode: (mode: SleepTimerMode) => void;
  onExportWav: () => void;
  onExportMp3: () => void;
  onClearTtsError: () => void;
}

export function ReaderView({
  articles,
  activeArticle,
  sentences,
  currentSentenceIndex,
  isPlaying,
  isPaused,
  isLoadingAudio,
  previewingVoiceId,
  ttsError,
  preferences,
  clonedVoices,
  storedOfflineModels,
  offlineDownloadProgress,
  downloadingModelId,
  offlineCacheProgress,
  cachedSentenceCount,
  sleepMode,
  sleepRemainingSec,
  exportProgress,
  exportFormat,
  mobileControlsOpen,
  onCloseMobileControls,
  onSelectArticle,
  onToggleFavorite,
  isEditing,
  editInitialCursorOffset,
  draftTitle,
  draftContent,
  editError,
  saveNotice,
  onSelectionAnchorChange,
  onEditorCursorChange,
  onStartEdit,
  onDraftTitleChange,
  onDraftContentChange,
  onCompactDraftBlankLines,
  onResetDraft,
  onSaveEdit,
  onCancelEdit,
  onDismissSaveNotice,
  onClickSentence,
  onTogglePlayPause,
  onStop,
  onUpdatePreferences,
  onUpdateFilters,
  onPreviewVoice,
  onOpenCloneModal,
  onDeleteClonedVoice,
  onDownloadOfflinePack,
  onDeleteOfflinePack,
  onCacheArticleOffline,
  onSpeakSelection,
  onAddSelectionToDictionary,
  onSetSleepMode,
  onExportWav,
  onExportMp3,
  onClearTtsError,
}: ReaderViewProps) {
  const [queueSearch, setQueueSearch] = useState('');
  const [voiceLangTab, setVoiceLangTab] = useState<'all' | 'vi' | 'en'>('all');
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);
  const [floatingEditToolbarPos, setFloatingEditToolbarPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [layout, setLayout] = useState<ReaderLayoutState>(loadReaderLayoutState);
  const [activeDragSide, setActiveDragSide] = useState<'left' | 'right' | null>(null);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const readingAreaRef = useRef<HTMLElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sentenceRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const layoutRef = useRef<ReaderLayoutState>(layout);
  const dragSessionRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startWidth: number;
  } | null>(null);

  useEffect(() => {
    layoutRef.current = layout;
    try {
      localStorage.setItem(READER_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }, [layout]);

  useEffect(() => {
    if (!activeDragSide) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (ev: MouseEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      const containerWidth = splitContainerRef.current?.clientWidth || window.innerWidth;
      const delta = ev.clientX - session.startX;
      if (session.side === 'left') {
        setLayout((prev) => ({
          ...prev,
          leftWidth: clampLeftPanelWidth(
            session.startWidth + delta,
            containerWidth,
            prev.rightWidth,
            prev.rightCollapsed
          ),
        }));
      } else {
        setLayout((prev) => ({
          ...prev,
          rightWidth: clampRightPanelWidth(
            session.startWidth - delta,
            containerWidth,
            prev.leftWidth,
            prev.leftCollapsed
          ),
        }));
      }
    };

    const handleMouseUp = () => {
      dragSessionRef.current = null;
      setActiveDragSide(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [activeDragSide]);

  const startResizeDrag = (side: 'left' | 'right', e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragSessionRef.current = {
      side,
      startX: e.clientX,
      startWidth: side === 'left' ? layoutRef.current.leftWidth : layoutRef.current.rightWidth,
    };
    setActiveDragSide(side);
  };

  const handleResizeKeyDown = (side: 'left' | 'right', e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 36 : 16;
    const containerWidth = splitContainerRef.current?.clientWidth || window.innerWidth;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (side === 'left') {
        setLayout((prev) => ({
          ...prev,
          leftWidth: clampLeftPanelWidth(
            prev.leftWidth - step,
            containerWidth,
            prev.rightWidth,
            prev.rightCollapsed
          ),
        }));
      } else {
        setLayout((prev) => ({
          ...prev,
          rightWidth: clampRightPanelWidth(
            prev.rightWidth + step,
            containerWidth,
            prev.leftWidth,
            prev.leftCollapsed
          ),
        }));
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (side === 'left') {
        setLayout((prev) => ({
          ...prev,
          leftWidth: clampLeftPanelWidth(
            prev.leftWidth + step,
            containerWidth,
            prev.rightWidth,
            prev.rightCollapsed
          ),
        }));
      } else {
        setLayout((prev) => ({
          ...prev,
          rightWidth: clampRightPanelWidth(
            prev.rightWidth - step,
            containerWidth,
            prev.leftWidth,
            prev.leftCollapsed
          ),
        }));
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      setLayout((prev) => ({
        ...prev,
        ...(side === 'left'
          ? { leftWidth: READER_LAYOUT_DEFAULTS.LEFT_WIDTH }
          : { rightWidth: READER_LAYOUT_DEFAULTS.RIGHT_WIDTH }),
      }));
    }
  };

  // Group sentences by paragraph index for natural prose layout
  const paragraphs = useMemo(() => {
    const map = new Map<number, SentenceItem[]>();
    for (const s of sentences) {
      const existing = map.get(s.paragraphIndex);
      if (existing) existing.push(s);
      else map.set(s.paragraphIndex, [s]);
    }
    return Array.from(map.entries());
  }, [sentences]);

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [articles, queueSearch]);

  const wordCount = useMemo(() => countWords(activeArticle.content), [activeArticle.content]);
  const estSeconds = useMemo(
    () => estimateReadingSeconds(wordCount, preferences.rate),
    [wordCount, preferences.rate]
  );

  const editWordCount = useMemo(() => countWords(draftContent), [draftContent]);
  const editLineCount = useMemo(
    () => (draftContent ? draftContent.replace(/\r\n?/g, '\n').split('\n').length : 0),
    [draftContent]
  );
  const hasUnsavedChanges =
    draftTitle !== activeArticle.title || draftContent !== activeArticle.content;

  // Continuously track text selection inside reader so clicking Sửa knows the exact selection start
  const preservingEditTapRef = useRef(false);
  useEffect(() => {
    if (isEditing) {
      onSelectionAnchorChange(null);
      return;
    }

    const syncSelectionAnchor = () => {
      if (preservingEditTapRef.current) return;
      const root = readingAreaRef.current;
      if (!root) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        if (sel && sel.anchorNode && root.contains(sel.anchorNode)) {
          onSelectionAnchorChange(null);
        }
        return;
      }
      const anchor = getSelectionAnchorFromDom(root, activeArticle.id, sel);
      if (anchor) {
        onSelectionAnchorChange(anchor);
      }
    };

    const handlePointerDownDoc = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-edit-trigger="true"]')) {
        preservingEditTapRef.current = true;
        window.setTimeout(() => {
          preservingEditTapRef.current = false;
        }, 350);
        return;
      }
      if (!readingAreaRef.current?.contains(target)) {
        onSelectionAnchorChange(null);
      }
    };

    document.addEventListener('selectionchange', syncSelectionAnchor);
    document.addEventListener('pointerdown', handlePointerDownDoc, true);
    return () => {
      document.removeEventListener('selectionchange', syncSelectionAnchor);
      document.removeEventListener('pointerdown', handlePointerDownDoc, true);
    };
  }, [activeArticle.id, isEditing, onSelectionAnchorChange]);

  // When entering edit mode, place caret at the start of selection or paused sentence and scroll editor to that caret without jumping to top of article
  useEffect(() => {
    if (!isEditing) {
      setFloatingEditToolbarPos(null);
      return;
    }
    setSelectionPopup(null);
    const timer = window.setTimeout(() => {
      const textarea = editorTextareaRef.current;
      if (!textarea) return;
      const clamped = Math.max(
        0,
        Math.min(editInitialCursorOffset, textarea.value.length)
      );
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(clamped, clamped);
      onEditorCursorChange(clamped);
      const markerTop = scrollTextareaToCaret(textarea, clamped);
      const rect = textarea.getBoundingClientRect();
      if (rect.top < 64 || rect.bottom > window.innerHeight - 64) {
        textarea.scrollIntoView({
          behavior: 'auto',
          block: window.innerWidth >= 1024 ? 'nearest' : 'center',
        });
      }
      setFloatingEditToolbarPos((prev) => {
        if (!prev) return prev;
        const updatedRect = textarea.getBoundingClientRect();
        const caretScreenY = updatedRect.top + (markerTop - textarea.scrollTop);
        return {
          top: Math.max(72, Math.min(updatedRect.bottom - 48, caretScreenY - 54)),
          left: Math.min(window.innerWidth - 360, Math.max(12, updatedRect.left + 12)),
        };
      });
    }, 30);
    return () => window.clearTimeout(timer);
    // Only run on transition into edit mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing]);

  // When exiting edit mode (Save or Cancel), scroll directly back to the active/edited sentence instead of jumping to the top of the article
  const wasEditingRef = useRef(false);
  useEffect(() => {
    if (wasEditingRef.current && !isEditing) {
      wasEditingRef.current = false;
      const timer = window.setTimeout(() => {
        const target = sentenceRefs.current.get(currentSentenceIndex);
        if (target) {
          target.scrollIntoView({
            behavior: 'auto',
            block: currentSentenceIndex > 0 ? 'center' : 'nearest',
          });
        }
      }, 25);
      return () => window.clearTimeout(timer);
    }
    wasEditingRef.current = isEditing;
  }, [isEditing, currentSentenceIndex]);

  // Auto-scroll active sentence into center of viewport when playing
  useEffect(() => {
    if (!preferences.autoScroll || !isPlaying) return;
    const target = sentenceRefs.current.get(currentSentenceIndex);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [currentSentenceIndex, isPlaying, preferences.autoScroll]);

  // Mouse/touch highlight selection toolbar inside reader
  const handleMouseUpInReader = () => {
    window.setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? '';
      if (text.length >= 2 && sel && sel.rangeCount > 0 && readingAreaRef.current) {
        const range = sel.getRangeAt(0);
        if (!readingAreaRef.current.contains(range.commonAncestorContainer)) {
          setSelectionPopup(null);
          return;
        }
        const anchor = getSelectionAnchorFromDom(
          readingAreaRef.current,
          activeArticle.id,
          sel
        );
        if (anchor) {
          onSelectionAnchorChange(anchor);
        }
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          setSelectionPopup({
            text,
            top: Math.max(72, rect.top - 48),
            left: Math.min(Math.max(12, window.innerWidth - 380), Math.max(12, rect.left)),
          });
          return;
        }
      }
      setSelectionPopup(null);
    }, 15);
  };

  // Theme tokens for reading paper surface
  const sheetClasses =
    preferences.theme === 'sepia'
      ? 'bg-[#FAF6EE] text-[#2D241E] border-[#E7DEC8]'
      : preferences.theme === 'dark'
        ? 'bg-slate-900 text-slate-100 border-slate-800'
        : 'bg-white text-slate-900 border-slate-200';

  const mutedTextClass =
    preferences.theme === 'sepia'
      ? 'text-[#6E5C4F]'
      : preferences.theme === 'dark'
        ? 'text-slate-400'
        : 'text-slate-500';

  const activeHighlightClass =
    preferences.theme === 'sepia'
      ? 'bg-amber-200/80 text-[#1F1712] rounded px-1 -mx-1'
      : preferences.theme === 'dark'
        ? 'bg-teal-900/75 text-teal-100 rounded px-1 -mx-1'
        : 'bg-teal-100/90 text-teal-950 rounded px-1 -mx-1';

  const editorInputClass =
    preferences.theme === 'sepia'
      ? 'bg-[#FFFDF8] text-[#2D241E] border-[#D7CBB4] placeholder:text-[#8E7C6C]'
      : preferences.theme === 'dark'
        ? 'bg-slate-950 text-slate-100 border-slate-700 placeholder:text-slate-500'
        : 'bg-slate-50/70 text-slate-900 border-slate-300 placeholder:text-slate-400';

  const isCurrentPackStored = storedOfflineModels.includes(preferences.offlineModelId);
  const isDownloadingCurrentPack = downloadingModelId === preferences.offlineModelId;

  const ControlsPanelContent = (
    <div className="space-y-6">
      {/* 1. Engine selection */}
      <section aria-labelledby="ctrl-engine-heading" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3
            id="ctrl-engine-heading"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Động cơ đọc (Tiếng Việt &amp; Tiếng Anh)
          </h3>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              onClearTtsError();
              onUpdatePreferences({ engine: 'offline-clone' });
            }}
            className={`min-w-0 truncate py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              preferences.engine === 'offline-clone'
                ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Clone Offline
          </button>
          <button
            type="button"
            onClick={() => {
              onClearTtsError();
              onUpdatePreferences({ engine: 'gemini' });
            }}
            className={`min-w-0 truncate py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              preferences.engine === 'gemini'
                ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            AI Gemini
          </button>
          <button
            type="button"
            onClick={() => {
              onClearTtsError();
              onUpdatePreferences({ engine: 'browser' });
            }}
            className={`min-w-0 truncate py-2 px-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              preferences.engine === 'browser'
                ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Trình duyệt
          </button>
        </div>

        {/* Offline Neural Pack Manager */}
        {preferences.engine === 'offline-clone' && (
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="offline-model-select"
                className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
              >
                Gói giọng Offline (Không WiFi)
              </label>
              {isCurrentPackStored && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  Đã lưu
                </span>
              )}
            </div>

            <select
              id="offline-model-select"
              value={preferences.offlineModelId}
              onChange={(e) =>
                onUpdatePreferences({
                  offlineModelId: e.target.value as OfflinePiperModelId,
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            >
              <optgroup label="Tiếng Việt Neural (4 gói)">
                {OFFLINE_PIPER_MODELS.filter((m) => m.id.startsWith('vi_')).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Tiếng Anh Mỹ & Anh Anh Neural (4 gói)">
                {OFFLINE_PIPER_MODELS.filter((m) => m.id.startsWith('en_')).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            </select>

            {isDownloadingCurrentPack && offlineDownloadProgress ? (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-teal-800 dark:text-teal-300 tabular-nums">
                  <span>
                    {offlineDownloadProgress.stage === 'warming'
                      ? 'Đang nạp bộ máy đọc offline...'
                      : 'Đang tải gói giọng về máy...'}
                  </span>
                  <span>{offlineDownloadProgress.percent}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 dark:bg-teal-400 transition-all"
                    style={{ width: `${offlineDownloadProgress.percent}%` }}
                  />
                </div>
              </div>
            ) : isCurrentPackStored ? (
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Sẵn sàng đọc khi mất mạng.</span>
                <button
                  type="button"
                  onClick={() => onDeleteOfflinePack(preferences.offlineModelId)}
                  className="text-rose-600 dark:text-rose-400 hover:underline font-medium whitespace-nowrap"
                >
                  Xóa gói
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onDownloadOfflinePack(preferences.offlineModelId)}
                disabled={Boolean(downloadingModelId)}
                className="w-full py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tải gói giọng Offline về máy</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. 14 Preset Voices (8 Vietnamese + 6 English) + Custom Cloned Voices */}
      <section aria-labelledby="ctrl-voices-heading">
        <div className="flex items-center justify-between mb-2 gap-2">
          <h3
            id="ctrl-voices-heading"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Giọng đọc ({VIETNAMESE_VOICES.length + clonedVoices.length})
          </h3>
          <button
            type="button"
            onClick={onOpenCloneModal}
            className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-700/25 text-teal-800 dark:text-teal-300 hover:bg-teal-100 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>Nhân bản giọng</span>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Lọc ngôn ngữ giọng đọc"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 mb-2.5"
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'vi', label: 'Tiếng Việt' },
              { id: 'en', label: 'Tiếng Anh' },
            ] as const
          ).map((tab) => {
            const active = voiceLangTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setVoiceLangTab(tab.id)}
                className={`py-1.5 px-2 rounded-lg text-xs transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
          {clonedVoices
            .filter((cv) => {
              if (voiceLangTab === 'vi') return !cv.baseModelId.startsWith('en_');
              if (voiceLangTab === 'en') return cv.baseModelId.startsWith('en_');
              return true;
            })
            .map((cv) => {
              const selected = preferences.voiceId === cv.id;
              const isPreviewing = previewingVoiceId === cv.id;
              return (
                <div
                  key={cv.id}
                  className={`p-3 flex items-start justify-between gap-2 transition-colors ${
                    selected ? 'bg-teal-50/75 dark:bg-teal-950/40' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ voiceId: cv.id })}
                    className="text-left flex-1 min-w-0 focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-sm font-semibold truncate ${
                          selected
                            ? 'text-teal-800 dark:text-teal-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {cv.name}
                      </span>
                      <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                        Clone · {cv.measuredF0Hz}Hz
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {cv.sourceLabel}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewVoice(cv.id)}
                      aria-label={`Nghe thử giọng ${cv.name}`}
                      className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      {isPreviewing ? (
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>Thử</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteClonedVoice(cv.id)}
                      aria-label={`Xóa giọng ${cv.name}`}
                      className="min-h-[30px] px-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}

          {VIETNAMESE_VOICES.filter((voice) => {
            if (voiceLangTab === 'vi') return voice.lang === 'vi-VN';
            if (voiceLangTab === 'en') return voice.lang === 'en-US' || voice.lang === 'en-GB';
            return true;
          }).map((voice) => {
            const selected = preferences.voiceId === voice.id;
            const isPreviewing = previewingVoiceId === voice.id;
            return (
              <div
                key={voice.id}
                className={`p-3 flex items-center justify-between gap-2 transition-colors ${
                  selected ? 'bg-teal-50/75 dark:bg-teal-950/40' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    const patch: Partial<ReaderPreferences> = { voiceId: voice.id };
                    if (
                      voice.preferredOfflineModelId &&
                      (storedOfflineModels.includes(voice.preferredOfflineModelId) ||
                        typeof navigator === 'undefined' ||
                        navigator.onLine)
                    ) {
                      patch.offlineModelId = voice.preferredOfflineModelId;
                    }
                    onUpdatePreferences(patch);
                  }}
                  className="text-left flex-1 min-w-0 focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
                >
                  <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                    <span
                      className={`text-sm font-semibold ${
                        selected
                          ? 'text-teal-800 dark:text-teal-300'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {voice.name}
                    </span>
                    {selected && (
                      <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                        Đang chọn
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {voice.regionLabel} · {voice.styleTag}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onPreviewVoice(voice.id)}
                  aria-label={`Nghe thử giọng ${voice.name}`}
                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                >
                  {isPreviewing ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>Thử</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Audio Pace & Pitch */}
      <section aria-labelledby="ctrl-pace-heading" className="space-y-3">
        <h3
          id="ctrl-pace-heading"
          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          Tốc độ & Ngắt nghỉ
        </h3>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <label htmlFor="speed-range" className="text-slate-600 dark:text-slate-400">
              Tốc độ đọc
            </label>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {preferences.rate.toFixed(2).replace(/\.00$/, '.0')}x
            </span>
          </div>
          <input
            id="speed-range"
            type="range"
            min={0.5}
            max={2.5}
            step={0.05}
            value={preferences.rate}
            onChange={(e) => onUpdatePreferences({ rate: Number(e.target.value) })}
            className="w-full accent-teal-700"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <label htmlFor="pitch-range" className="text-slate-600 dark:text-slate-400">
              Cao độ (giọng trình duyệt)
            </label>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {preferences.pitch.toFixed(2)}
            </span>
          </div>
          <input
            id="pitch-range"
            type="range"
            min={0.7}
            max={1.3}
            step={0.05}
            value={preferences.pitch}
            onChange={(e) => onUpdatePreferences({ pitch: Number(e.target.value) })}
            className="w-full accent-teal-700"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <label htmlFor="pause-range" className="text-slate-600 dark:text-slate-400">
              Nghỉ giữa các câu
            </label>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {preferences.filters.pauseBetweenSentencesMs} ms
            </span>
          </div>
          <input
            id="pause-range"
            type="range"
            min={0}
            max={1200}
            step={50}
            value={preferences.filters.pauseBetweenSentencesMs}
            onChange={(e) =>
              onUpdateFilters({ pauseBetweenSentencesMs: Number(e.target.value) })
            }
            className="w-full accent-teal-700"
          />
        </div>
      </section>

      {/* 4. Reading Appearance */}
      <section aria-labelledby="ctrl-appearance-heading" className="space-y-3">
        <h3
          id="ctrl-appearance-heading"
          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          Giao diện trang đọc
        </h3>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'light', label: 'Sáng' },
              { id: 'sepia', label: 'Giấy ấm' },
              { id: 'dark', label: 'Ban đêm' },
            ] as const
          ).map((themeOpt) => (
            <button
              key={themeOpt.id}
              type="button"
              onClick={() => onUpdatePreferences({ theme: themeOpt.id })}
              className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                preferences.theme === themeOpt.id
                  ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {themeOpt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onUpdatePreferences({ font: 'serif' })}
            className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors ${
              preferences.font === 'serif'
                ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            Chữ Sách (Serif)
          </button>
          <button
            type="button"
            onClick={() => onUpdatePreferences({ font: 'sans' })}
            className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors ${
              preferences.font === 'sans'
                ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            Hiện đại (Sans)
          </button>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <label htmlFor="fontsize-range" className="text-slate-600 dark:text-slate-400">
              Cỡ chữ
            </label>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {preferences.fontSize}px
            </span>
          </div>
          <input
            id="fontsize-range"
            type="range"
            min={15}
            max={26}
            step={1}
            value={preferences.fontSize}
            onChange={(e) => onUpdatePreferences({ fontSize: Number(e.target.value) })}
            className="w-full accent-teal-700"
          />
        </div>
      </section>

      {/* 5. Sleep Timer */}
      <section aria-labelledby="ctrl-timer-heading" className="space-y-2">
        <div className="flex items-center justify-between">
          <h3
            id="ctrl-timer-heading"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Hẹn giờ tắt
          </h3>
          {sleepRemainingSec !== null && (
            <span className="text-xs font-mono tabular-nums text-teal-700 dark:text-teal-400">
              Còn {formatDuration(sleepRemainingSec)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { val: null, label: 'Tắt' },
              { val: 5, label: '5 phút' },
              { val: 15, label: '15 phút' },
              { val: 30, label: '30 phút' },
              { val: 60, label: '60 phút' },
              { val: 'end-of-article', label: 'Hết bài' },
            ] as Array<{ val: SleepTimerMode; label: string }>
          ).map((item) => (
            <button
              key={String(item.val)}
              type="button"
              onClick={() => onSetSleepMode(item.val)}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                sleepMode === item.val
                  ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );

  return (
    <div className="max-w-[1680px] mx-auto px-3 sm:px-5 pt-4 pb-24 lg:pb-3">
      <div ref={splitContainerRef} className="lg:flex lg:items-stretch lg:gap-0">
        {/* Left Sidebar: Quick Reading Queue */}
        {layout.leftCollapsed ? (
          <aside
            aria-label="Danh sách bài đang chờ (đang thu gọn)"
            className="hidden lg:flex lg:flex-col items-center py-3 w-11 shrink-0 lg:h-[calc(100vh-160px)] border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setLayout((prev) => ({ ...prev, leftCollapsed: false }))}
              aria-label="Mở rộng danh sách đọc"
              title="Mở rộng danh sách đọc"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          </aside>
        ) : (
          <aside
            aria-label="Danh sách bài đang chờ"
            style={{ width: `${layout.leftWidth}px` }}
            className="hidden lg:flex lg:flex-col shrink-0 lg:h-[calc(100vh-160px)] border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                  Danh sách đọc ({articles.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setLayout((prev) => ({ ...prev, leftCollapsed: true }))}
                  aria-label="Thu gọn danh sách đọc"
                  title="Thu gọn để mở rộng khung đọc"
                  className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder="Tìm bài viết..."
                  aria-label="Tìm bài trong danh sách đọc"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto reader-scroll divide-y divide-slate-100 dark:divide-slate-800">
              {filteredQueue.map((art) => {
                const isSelected = art.id === activeArticle.id;
                const words = countWords(art.content);
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onSelectArticle(art.id)}
                    className={`w-full text-left p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                      isSelected ? 'bg-teal-50/70 dark:bg-teal-950/40' : ''
                    }`}
                  >
                    <div
                      className={`text-sm font-semibold line-clamp-2 ${
                        isSelected
                          ? 'text-teal-800 dark:text-teal-300'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {art.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5 tabular-nums">
                      <span className="truncate">{art.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">{words} từ</span>
                    </div>
                  </button>
                );
              })}
              {filteredQueue.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Không tìm thấy bài viết phù hợp.
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Left Drag Resize Handle */}
        {layout.leftCollapsed ? (
          <div className="hidden lg:block w-3 shrink-0" aria-hidden="true" />
        ) : (
          <div
            role="separator"
            tabIndex={0}
            data-testid="reader-resize-left"
            aria-orientation="vertical"
            aria-label="Kéo chuột để co giãn độ rộng ô đọc bên trái"
            aria-valuemin={READER_LAYOUT_DEFAULTS.MIN_LEFT_WIDTH}
            aria-valuemax={READER_LAYOUT_DEFAULTS.MAX_LEFT_WIDTH}
            aria-valuenow={layout.leftWidth}
            title="Kéo chuột sang trái/phải để co giãn ô bài đọc (nhấp đúp để đặt lại)"
            onMouseDown={(e) => startResizeDrag('left', e)}
            onDoubleClick={() =>
              setLayout((prev) => ({
                ...prev,
                leftWidth: READER_LAYOUT_DEFAULTS.LEFT_WIDTH,
              }))
            }
            onKeyDown={(e) => handleResizeKeyDown('left', e)}
            className="hidden lg:flex w-3.5 shrink-0 cursor-col-resize select-none items-center justify-center group focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
          >
            <div
              className={`w-1 rounded-full flex items-center justify-center transition-all ${
                activeDragSide === 'left'
                  ? 'h-24 bg-teal-600 dark:bg-teal-400'
                  : 'h-14 bg-slate-200 dark:bg-slate-700 group-hover:h-20 group-hover:bg-teal-600 dark:group-hover:bg-teal-400'
              }`}
            >
              <GripVertical
                className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>
        )}

        {/* Center Main Reading Paper (Internal Vertical Scroll on Desktop + Flex-1 Resizable Width) */}
        <main
          ref={readingAreaRef}
          onMouseUp={isEditing ? undefined : handleMouseUpInReader}
          onTouchEnd={isEditing ? undefined : handleMouseUpInReader}
          aria-label="Nội dung bài đọc"
          className={`flex-1 min-w-0 lg:min-w-[340px] lg:h-[calc(100vh-160px)] lg:overflow-y-scroll reader-scroll border rounded-2xl px-6 sm:px-10 py-8 transition-colors ${sheetClasses}`}
        >
          {/* Floating Mouse-Selection Reader Bar */}
          {((!isEditing && selectionPopup) || (isEditing && floatingEditToolbarPos)) && (() => {
            const activePos = isEditing ? floatingEditToolbarPos! : selectionPopup!;
            return (
              <div
                role="toolbar"
                aria-label="Công cụ đọc đoạn vừa quét chuột"
                style={{ top: activePos.top, left: activePos.left }}
                className="fixed z-40 flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-900 text-white shadow-xl border border-slate-700 max-w-[calc(100vw-24px)]"
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (isEditing) {
                      const ta = editorTextareaRef.current;
                      const selectedInEditor =
                        ta && ta.selectionEnd > ta.selectionStart
                          ? ta.value.slice(ta.selectionStart, ta.selectionEnd).trim()
                          : '';
                      const snippet =
                        selectedInEditor ||
                        (ta ? ta.value.slice(ta.selectionStart, ta.selectionStart + 240).trim() : '');
                      if (snippet) onSpeakSelection(snippet);
                      return;
                    }
                    if (selectionPopup) {
                      onSpeakSelection(selectionPopup.text);
                      setSelectionPopup(null);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Đọc đoạn chọn</span>
                </button>

                <button
                  key="popup-edit-btn"
                  type="button"
                  data-edit-trigger="true"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (isEditing) {
                      editorTextareaRef.current?.focus();
                      return;
                    }
                    if (selectionPopup) {
                      setFloatingEditToolbarPos({
                        top: selectionPopup.top,
                        left: selectionPopup.left,
                      });
                    }
                    onStartEdit();
                  }}
                  aria-pressed={isEditing}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                    isEditing
                      ? 'bg-slate-700 text-teal-300 border border-teal-500/40'
                      : 'hover:bg-slate-800 text-white'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sửa</span>
                </button>

                <button
                  key="popup-save-btn"
                  type="button"
                  disabled={!isEditing}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (!isEditing) return;
                    const cursorNow = editorTextareaRef.current?.selectionStart;
                    onSaveEdit(false, cursorNow);
                  }}
                  title={
                    isEditing
                      ? 'Lưu nội dung và đặt con trỏ tại vị trí hiện tại'
                      : 'Bấm Sửa để chỉnh sửa đoạn vừa chọn rồi bấm Lưu'
                  }
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                    isEditing
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800/70 text-slate-400 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lưu</span>
                </button>

                {!isEditing && selectionPopup && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddSelectionToDictionary(selectionPopup.text);
                      setSelectionPopup(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <BookMarked className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sửa phát âm</span>
                  </button>
                )}
              </div>
            );
          })()}

          {/* Error banner if Gemini TTS reports missing key or failure */}
          {ttsError && (
            <div
              role="alert"
              className="mb-6 p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                <span>{ttsError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {preferences.engine !== 'offline-clone' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearTtsError();
                      onUpdatePreferences({ engine: 'offline-clone' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-teal-800 text-white text-xs font-semibold hover:bg-teal-700 whitespace-nowrap"
                  >
                    Dùng Clone Offline
                  </button>
                )}
                {preferences.engine !== 'browser' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearTtsError();
                      onUpdatePreferences({ engine: 'browser' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold hover:bg-amber-800 whitespace-nowrap"
                  >
                    Dùng giọng Trình duyệt
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClearTtsError}
                  aria-label="Đóng thông báo lỗi"
                  className="p-1.5 rounded-lg hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Article Header */}
          <div className="pb-6 border-b border-current/10">
            {isEditing ? (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="reader-title-editor"
                    className={`block text-xs font-semibold mb-1.5 ${mutedTextClass}`}
                  >
                    Tiêu đề bài đọc
                  </label>
                  <input
                    id="reader-title-editor"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => onDraftTitleChange(e.target.value)}
                    placeholder="Nhập tiêu đề bài đọc..."
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-lg sm:text-xl font-bold focus:outline-none focus:ring-2 focus:ring-teal-600 ${editorInputClass}`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className={`flex flex-wrap items-center gap-2 text-xs tabular-nums ${mutedTextClass}`}>
                    <span>{editWordCount} từ</span>
                    <span aria-hidden="true">·</span>
                    <span>{editLineCount} dòng</span>
                    <button
                      type="button"
                      onClick={onCompactDraftBlankLines}
                      className="ml-1 px-2.5 py-1 rounded-lg border border-current/15 hover:bg-current/5 font-medium transition-colors whitespace-nowrap"
                    >
                      Gọn dòng trống
                    </button>
                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        onClick={onResetDraft}
                        className="px-2.5 py-1 rounded-lg border border-current/15 hover:bg-current/5 font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Khôi phục gốc</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onCancelEdit}
                    className="min-h-[36px] px-3.5 rounded-lg border border-current/20 text-xs font-medium hover:bg-current/5 transition-colors whitespace-nowrap"
                  >
                    Hủy sửa
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug [text-wrap:balance]">
                  {activeArticle.title}
                </h1>

                <div className={`mt-3 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm ${mutedTextClass}`}>
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    <span>{activeArticle.source}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeArticle.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{wordCount} từ</span>
                    <span aria-hidden="true">·</span>
                    <span>~{formatDuration(estSeconds)} nghe</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onTogglePlayPause}
                      disabled={sentences.length === 0}
                      className="min-h-[36px] px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      {isLoadingAudio && !isPaused ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : isPlaying && !isPaused ? (
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isPlaying && !isPaused ? 'Tạm dừng' : isPaused ? 'Tiếp tục' : 'Đọc bài'}
                      </span>
                    </button>

                    {(isPlaying || isPaused) && (
                      <button
                        type="button"
                        onClick={onStop}
                        className="min-h-[36px] px-3 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Dừng</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(activeArticle.id)}
                      aria-label={activeArticle.isFavorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}
                      className={`min-h-[36px] px-3 rounded-lg border border-current/15 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        activeArticle.isFavorite ? 'text-rose-600 dark:text-rose-400' : ''
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${activeArticle.isFavorite ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{activeArticle.isFavorite ? 'Đã thích' : 'Yêu thích'}</span>
                    </button>

                    {preferences.engine !== 'browser' && (
                      <button
                        type="button"
                        onClick={onCacheArticleOffline}
                        disabled={Boolean(offlineCacheProgress)}
                        className="min-h-[36px] px-3 rounded-lg border border-current/15 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-current/5 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        {offlineCacheProgress ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            <span className="tabular-nums">
                              Đang lưu {offlineCacheProgress.current}/{offlineCacheProgress.total}
                            </span>
                          </>
                        ) : cachedSentenceCount >= sentences.length && sentences.length > 0 ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                            <span className="tabular-nums">Đã lưu Offline ({cachedSentenceCount}/{sentences.length})</span>
                          </>
                        ) : (
                          <>
                            <HardDriveDownload className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Lưu nghe Offline</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onExportWav}
                      disabled={Boolean(exportProgress)}
                      className="min-h-[36px] px-3 rounded-lg border border-current/15 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-current/5 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      {exportProgress && exportFormat === 'wav' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span className="tabular-nums">
                            WAV {exportProgress.current}/{exportProgress.total}
                          </span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Xuất .WAV</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={onExportMp3}
                      disabled={Boolean(exportProgress)}
                      className="min-h-[36px] px-3 rounded-lg border border-current/15 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-current/5 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      {exportProgress && exportFormat === 'mp3' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span className="tabular-nums">
                            MP3 {exportProgress.current}/{exportProgress.total}
                          </span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Xuất .MP3</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Status or validation banner */}
          {!isEditing && saveNotice && (
            <div
              role="status"
              className="mt-4 px-4 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-xs sm:text-sm text-teal-900 dark:text-teal-200 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>{saveNotice}</span>
              </div>
              <button
                type="button"
                onClick={onDismissSaveNotice}
                aria-label="Đóng thông báo đã lưu"
                className="p-1 rounded-md hover:bg-teal-100 dark:hover:bg-teal-900/60"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {isEditing && editError && (
            <div
              role="alert"
              className="mt-4 px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-700 dark:text-red-300"
            >
              {editError}
            </div>
          )}

          {isEditing ? (
            <div className="mt-4 space-y-2.5">
              <p className={`text-xs ${mutedTextClass}`}>
                Mẹo: Sửa lỗi chính tả, nhấn Enter để xuống dòng tách đoạn hoặc xóa bỏ phần văn bản thừa, rồi bấm nút &ldquo;Lưu&rdquo; ở thanh dưới.
              </p>
              <label htmlFor="reader-content-editor" className="sr-only">
                Chỉnh sửa nội dung bài đọc
              </label>
              <textarea
                id="reader-content-editor"
                ref={editorTextareaRef}
                value={draftContent}
                onChange={(e) => {
                  onEditorCursorChange(e.currentTarget.selectionStart);
                  onDraftContentChange(e.target.value);
                }}
                onSelect={(e) => onEditorCursorChange(e.currentTarget.selectionStart)}
                onKeyUp={(e) => onEditorCursorChange(e.currentTarget.selectionStart)}
                onClick={(e) => onEditorCursorChange(e.currentTarget.selectionStart)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    onSaveEdit(false, e.currentTarget.selectionStart);
                  }
                }}
                rows={16}
                placeholder="Nhập hoặc chỉnh sửa nội dung văn bản..."
                className={`w-full min-h-[360px] sm:min-h-[460px] p-4 rounded-xl border resize-y focus:outline-none focus:ring-2 focus:ring-teal-600 ${editorInputClass} ${
                  preferences.font === 'serif' ? 'font-reader-serif' : 'font-reader-sans'
                }`}
                style={{
                  fontSize: `${preferences.fontSize}px`,
                  lineHeight: preferences.lineHeight,
                }}
              />
            </div>
          ) : (
            <>
              {/* Interactive Hint Line */}
              <p className={`mt-4 text-xs ${mutedTextClass}`}>
                Mẹo: Nhấp vào bất kỳ câu nào để đọc từ vị trí đó, hoặc quét chuột bôi đen cụm từ để đọc riêng đoạn đã chọn.
              </p>

              {/* Synchronized Sentences Prose */}
              <div
                className={`mt-6 ${
                  preferences.font === 'serif' ? 'font-reader-serif' : 'font-reader-sans'
                }`}
                style={{
                  fontSize: `${preferences.fontSize}px`,
                  lineHeight: preferences.lineHeight,
                }}
              >
                {paragraphs.map(([pIdx, pSentences]) => (
                  <p key={pIdx} className="mb-5 last:mb-0">
                    {pSentences.map((sentence, idxInPara) => {
                      const isCurrent = sentence.index === currentSentenceIndex;
                      return (
                        <span key={sentence.id}>
                          <span
                            ref={(el) => {
                              if (el) sentenceRefs.current.set(sentence.index, el);
                              else sentenceRefs.current.delete(sentence.index);
                            }}
                            data-sentence-index={sentence.index}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              onSelectionAnchorChange(null);
                              onClickSentence(sentence.index);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectionAnchorChange(null);
                                onClickSentence(sentence.index);
                              }
                            }}
                            aria-current={isCurrent ? 'step' : undefined}
                            className={`inline transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-teal-600 ${
                              isCurrent
                                ? activeHighlightClass
                                : 'hover:bg-current/5 rounded px-0.5 -mx-0.5'
                            }`}
                          >
                            {sentence.text}
                          </span>
                          {idxInPara < pSentences.length - 1 ? ' ' : ''}
                        </span>
                      );
                    })}
                  </p>
                ))}
              </div>
            </>
          )}
        </main>

        {/* Right Drag Resize Handle */}
        {layout.rightCollapsed ? (
          <div className="hidden lg:block w-3 shrink-0" aria-hidden="true" />
        ) : (
          <div
            role="separator"
            tabIndex={0}
            data-testid="reader-resize-right"
            aria-orientation="vertical"
            aria-label="Kéo chuột để co giãn độ rộng ô đọc bên phải"
            aria-valuemin={READER_LAYOUT_DEFAULTS.MIN_RIGHT_WIDTH}
            aria-valuemax={READER_LAYOUT_DEFAULTS.MAX_RIGHT_WIDTH}
            aria-valuenow={layout.rightWidth}
            title="Kéo chuột sang trái/phải để co giãn ô bài đọc (nhấp đúp để đặt lại)"
            onMouseDown={(e) => startResizeDrag('right', e)}
            onDoubleClick={() =>
              setLayout((prev) => ({
                ...prev,
                rightWidth: READER_LAYOUT_DEFAULTS.RIGHT_WIDTH,
              }))
            }
            onKeyDown={(e) => handleResizeKeyDown('right', e)}
            className="hidden lg:flex w-3.5 shrink-0 cursor-col-resize select-none items-center justify-center group focus-visible:outline-2 focus-visible:outline-teal-600 rounded"
          >
            <div
              className={`w-1 rounded-full flex items-center justify-center transition-all ${
                activeDragSide === 'right'
                  ? 'h-24 bg-teal-600 dark:bg-teal-400'
                  : 'h-14 bg-slate-200 dark:bg-slate-700 group-hover:h-20 group-hover:bg-teal-600 dark:group-hover:bg-teal-400'
              }`}
            >
              <GripVertical
                className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>
        )}

        {/* Right Desktop Controls Rail */}
        {layout.rightCollapsed ? (
          <aside
            aria-label="Cài đặt giọng đọc và giao diện (đang thu gọn)"
            className="hidden lg:flex lg:flex-col items-center py-3 w-11 shrink-0 lg:h-[calc(100vh-160px)] border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setLayout((prev) => ({ ...prev, rightCollapsed: false }))}
              aria-label="Mở rộng bảng điều khiển giọng đọc"
              title="Mở rộng bảng điều khiển giọng đọc"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <PanelRightOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          </aside>
        ) : (
          <aside
            aria-label="Cài đặt giọng đọc và giao diện"
            style={{ width: `${layout.rightWidth}px` }}
            className="hidden lg:flex lg:flex-col shrink-0 lg:h-[calc(100vh-160px)] border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                Giọng đọc &amp; Tùy chỉnh
              </span>
              <button
                type="button"
                onClick={() => setLayout((prev) => ({ ...prev, rightCollapsed: true }))}
                aria-label="Thu gọn bảng điều khiển giọng đọc"
                title="Thu gọn để mở rộng khung đọc"
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <PanelRightClose className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto reader-scroll p-4">
              {ControlsPanelContent}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Bottom Sheet Controls Drawer */}
      {mobileControlsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tùy chỉnh giọng đọc"
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-end"
        >
          <div className="w-full max-h-[85vh] bg-white dark:bg-slate-900 rounded-t-3xl border-t border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Giọng đọc & Giao diện
              </h2>
              <button
                type="button"
                onClick={onCloseMobileControls}
                aria-label="Đóng bảng tùy chỉnh"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">{ControlsPanelContent}</div>
          </div>
        </div>
      )}
    </div>
  );
}
