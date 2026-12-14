import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddArticleModal } from './components/AddArticleModal';
import { DictionaryView } from './components/DictionaryView';
import { ExtensionView } from './components/ExtensionView';
import { LibraryView } from './components/LibraryView';
import { PlayerBar } from './components/PlayerBar';
import { ReaderView } from './components/ReaderView';
import { TopNav } from './components/TopNav';
import { VoiceCloneModal } from './components/VoiceCloneModal';
import {
  DEFAULT_PREFERENCES,
  DEFAULT_PRONUNCIATION_RULES,
  SAMPLE_ARTICLES,
} from './data/sampleArticles';
import { VIETNAMESE_VOICES } from './data/voices';
import { useSpeechEngine } from './hooks/useSpeechEngine';
import type {
  AppView,
  Article,
  ClonedVoiceProfile,
  PronunciationRule,
  ReaderPreferences,
} from './types/reader';
import {
  loadArticlesFromLibraryDb,
  safeSaveArticlesToLocalStorage,
  safeSaveToLocalStorage,
  saveArticlesToLibraryDb,
} from './utils/libraryStorage';
import { normalizeOfflineModelId } from './utils/offlineVoiceEngine';
import {
  isLikelyMobileDevice,
  resolveInitialEngineForEnvironment,
} from './utils/appLinks';
import {
  applyArticleEdits,
  cleanExtraBlankLines,
  findSentenceOffsetInContent,
  normalizeEditedText,
  remapOffsetAfterCleanBlankLines,
  resolveResumeSentenceIndexAfterEdit,
  splitIntoSentences,
  type EditAnchor,
} from './utils/textProcessor';

export interface ReaderSelectionAnchor {
  articleId: string;
  sentenceIndex: number;
  offsetInSentence: number;
  selectedText: string;
}

const STORAGE_KEYS = {
  ARTICLES: 'voice_vn_articles_v1',
  ACTIVE_ID: 'voice_vn_active_article_v1',
  PREFS: 'voice_vn_prefs_v1',
  RULES: 'voice_vn_rules_v1',
  CLONED_VOICES: 'voice_vn_cloned_voices_v1',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [articles, setArticles] = useState<Article[]>(() =>
    loadFromStorage<Article[]>(STORAGE_KEYS.ARTICLES, SAMPLE_ARTICLES)
  );
  const [activeArticleId, setActiveArticleId] = useState<string>(() =>
    loadFromStorage<string>(STORAGE_KEYS.ACTIVE_ID, SAMPLE_ARTICLES[0].id)
  );
  const [preferences, setPreferences] = useState<ReaderPreferences>(() => {
    const rawSaved = (() => {
      try {
        return localStorage.getItem(STORAGE_KEYS.PREFS);
      } catch {
        return null;
      }
    })();
    const loaded = loadFromStorage<Partial<ReaderPreferences>>(STORAGE_KEYS.PREFS, {});
    const isMobile =
      typeof window !== 'undefined'
        ? isLikelyMobileDevice(navigator.userAgent, window.innerWidth)
        : false;
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const initialEngine = resolveInitialEngineForEnvironment({
      search: typeof window !== 'undefined' ? window.location.search : '',
      hasSavedPrefs: Boolean(rawSaved),
      savedEngine: loaded.engine,
      isOnline,
      isMobile,
    });
    return {
      ...DEFAULT_PREFERENCES,
      ...loaded,
      engine: initialEngine,
      offlineModelId: normalizeOfflineModelId(loaded.offlineModelId),
      filters: {
        ...DEFAULT_PREFERENCES.filters,
        ...(loaded.filters ?? {}),
      },
    };
  });
  const [rules, setRules] = useState<PronunciationRule[]>(() =>
    loadFromStorage<PronunciationRule[]>(STORAGE_KEYS.RULES, DEFAULT_PRONUNCIATION_RULES)
  );
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceProfile[]>(() =>
    loadFromStorage<ClonedVoiceProfile[]>(STORAGE_KEYS.CLONED_VOICES, [])
  );

  const [activeView, setActiveView] = useState<AppView>('reader');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [dictPrefill, setDictPrefill] = useState('');
  const [isEditingArticle, setIsEditingArticle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [editInitialCursorOffset, setEditInitialCursorOffset] = useState(0);
  const hasLoadedDbRef = useRef(false);
  const readerSelectionRef = useRef<ReaderSelectionAnchor | null>(null);
  const editAnchorRef = useRef<EditAnchor | null>(null);
  const initialEditAnchorRef = useRef<EditAnchor | null>(null);
  const editorCursorRef = useRef<number | null>(null);

  // Hydrate full library (including large PDF/Word/PRC books) from IndexedDB
  useEffect(() => {
    let active = true;
    loadArticlesFromLibraryDb().then((stored) => {
      if (!active) return;
      hasLoadedDbRef.current = true;
      if (stored && stored.length > 0) {
        setArticles((prev) => {
          const existingIds = new Set(stored.map((a) => a.id));
          const extraNew = prev.filter(
            (a) => !existingIds.has(a.id) && !SAMPLE_ARTICLES.some((s) => s.id === a.id)
          );
          return [...extraNew, ...stored];
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const autoOnlineRef = useRef<boolean>(false);

  // Sync URL query import (?importText=..., ?voiceId=..., ?engine=..., ?mode=online)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const imported = params.get('importText');
    const engineParam = params.get('engine');
    const voiceIdParam = params.get('voiceId');
    const modeParam = (params.get('mode') || '').toLowerCase();
    const onlineParam = (params.get('online') || '').toLowerCase();
    const wantsAutoOnline =
      modeParam === 'online' || onlineParam === '1' || onlineParam === 'true';

    const validVoice = voiceIdParam && VIETNAMESE_VOICES.some((v) => v.id === voiceIdParam)
      ? VIETNAMESE_VOICES.find((v) => v.id === voiceIdParam)
      : undefined;
    const validEngine =
      engineParam === 'offline-clone' || engineParam === 'gemini' || engineParam === 'browser'
        ? engineParam
        : undefined;

    if (wantsAutoOnline) {
      autoOnlineRef.current = true;
    }

    if (validVoice || validEngine || wantsAutoOnline) {
      setPreferences((prev) => ({
        ...prev,
        ...(validEngine
          ? { engine: validEngine }
          : wantsAutoOnline && (typeof navigator === 'undefined' || navigator.onLine !== false)
            ? { engine: 'gemini' }
            : {}),
        ...(validVoice ? { voiceId: validVoice.id } : {}),
        ...(validVoice?.preferredOfflineModelId
          ? { offlineModelId: validVoice.preferredOfflineModelId }
          : {}),
      }));
    }

    if (imported && imported.trim()) {
      const title = params.get('title')?.trim() || 'Đoạn văn bản từ trình duyệt';
      const newArt: Article = {
        id: `art-${Date.now()}`,
        title,
        source: 'Extension @Voice VN',
        category: 'Tin tức',
        content: imported.trim(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        currentSentenceIndex: 0,
        isFavorite: false,
        isCompleted: false,
      };
      setArticles((prev) => [newArt, ...prev]);
      setActiveArticleId(newArt.id);
      setActiveView('reader');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (validVoice || validEngine || wantsAutoOnline) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Automatically restore online AI Gemini engine when network returns in auto-online mobile mode
  useEffect(() => {
    const handleOnline = () => {
      if (!autoOnlineRef.current) return;
      setPreferences((prev) => (prev.engine === 'gemini' ? prev : { ...prev, engine: 'gemini' }));
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // Persist articles to IndexedDB (unlimited for large PDF books) + safe localStorage mirror
  useEffect(() => {
    safeSaveArticlesToLocalStorage(STORAGE_KEYS.ARTICLES, articles);
    if (hasLoadedDbRef.current) {
      void saveArticlesToLibraryDb(articles);
    }
  }, [articles]);

  useEffect(() => {
    safeSaveToLocalStorage(STORAGE_KEYS.ACTIVE_ID, activeArticleId);
  }, [activeArticleId]);

  useEffect(() => {
    safeSaveToLocalStorage(STORAGE_KEYS.PREFS, preferences);
  }, [preferences]);

  useEffect(() => {
    safeSaveToLocalStorage(STORAGE_KEYS.RULES, rules);
  }, [rules]);

  useEffect(() => {
    safeSaveToLocalStorage(STORAGE_KEYS.CLONED_VOICES, clonedVoices);
  }, [clonedVoices]);

  // Sync <html> dark class for Tailwind v4 @custom-variant dark
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [preferences.theme]);

  const activeArticle = useMemo(
    () => articles.find((a) => a.id === activeArticleId) ?? articles[0],
    [articles, activeArticleId]
  );

  const sentences = useMemo(
    () => splitIntoSentences(activeArticle?.content ?? ''),
    [activeArticle?.content]
  );

  const handleSentenceIndexChange = useCallback(
    (index: number) => {
      if (!activeArticle) return;
      setArticles((prev) =>
        prev.map((a) =>
          a.id === activeArticle.id
            ? { ...a, currentSentenceIndex: index, updatedAt: Date.now() }
            : a
        )
      );
    },
    [activeArticle]
  );

  const handleArticleCompleted = useCallback(() => {
    if (!activeArticle) return;
    setArticles((prev) =>
      prev.map((a) =>
        a.id === activeArticle.id
          ? { ...a, isCompleted: true, currentSentenceIndex: 0, updatedAt: Date.now() }
          : a
      )
    );
  }, [activeArticle]);

  const speech = useSpeechEngine({
    sentences,
    preferences,
    rules,
    clonedVoices,
    initialSentenceIndex: activeArticle?.currentSentenceIndex ?? 0,
    onSentenceIndexChange: handleSentenceIndexChange,
    onArticleCompleted: handleArticleCompleted,
  });

  const handleUpdatePreferences = useCallback((patch: Partial<ReaderPreferences>) => {
    if (patch.engine && patch.engine !== 'gemini') {
      autoOnlineRef.current = false;
    } else if (patch.engine === 'gemini') {
      autoOnlineRef.current = true;
    }
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateFilters = useCallback(
    (patch: Partial<ReaderPreferences['filters']>) => {
      setPreferences((prev) => ({
        ...prev,
        filters: { ...prev.filters, ...patch },
      }));
    },
    []
  );

  const handleOpenArticle = useCallback(
    (id: string, autoPlay: boolean) => {
      speech.stop();
      setActiveArticleId(id);
      setActiveView('reader');
      if (autoPlay) {
        const target = articles.find((a) => a.id === id);
        window.setTimeout(() => {
          speech.playFrom(target?.currentSentenceIndex ?? 0);
        }, 40);
      }
    },
    [articles, speech]
  );

  const handleAddArticle = useCallback(
    (
      data: Pick<Article, 'title' | 'source' | 'category' | 'content'>,
      playImmediately: boolean
    ) => {
      const created: Article = {
        id: `art-${Date.now()}`,
        title: data.title,
        source: data.source,
        category: data.category,
        content: data.content,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        currentSentenceIndex: 0,
        isFavorite: false,
        isCompleted: false,
      };
      setArticles((prev) => [created, ...prev]);
      speech.stop();
      setActiveArticleId(created.id);
      setActiveView('reader');
      if (playImmediately) {
        window.setTimeout(() => {
          speech.playFrom(0);
        }, 60);
      }
    },
    [speech]
  );

  const handleToggleFavorite = useCallback((id: string) => {
    setArticles((prev) =>
      prev.map((a) => (a.id === id ? { ...a, isFavorite: !a.isFavorite } : a))
    );
  }, []);

  // Exit edit mode safely when switching active article
  useEffect(() => {
    setIsEditingArticle(false);
    setEditError(null);
    setSaveNotice(null);
    readerSelectionRef.current = null;
    editAnchorRef.current = null;
    initialEditAnchorRef.current = null;
    editorCursorRef.current = null;
  }, [activeArticleId]);

  useEffect(() => {
    if (!saveNotice) return;
    const timer = window.setTimeout(() => setSaveNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [saveNotice]);

  const handleSelectionAnchorChange = useCallback(
    (anchor: ReaderSelectionAnchor | null) => {
      readerSelectionRef.current = anchor;
    },
    []
  );

  const handleEditorCursorChange = useCallback((offset: number) => {
    editorCursorRef.current = offset;
  }, []);

  const handleSaveArticleEdit = useCallback(
    (
      articleId: string,
      nextTitle: string,
      nextContentRaw: string,
      playImmediately = false,
      overrideCursorOffset?: number
    ): boolean => {
      const target = articles.find((a) => a.id === articleId);
      if (!target) return false;
      const nextContent = normalizeEditedText(nextContentRaw);
      if (!nextContent) return false;
      const nextSentences = splitIntoSentences(nextContent);
      if (nextSentences.length === 0) return false;

      const anchor = editAnchorRef.current;
      const cursorBeforeSave =
        typeof overrideCursorOffset === 'number'
          ? overrideCursorOffset
          : editorCursorRef.current;
      const resumeIndex = resolveResumeSentenceIndexAfterEdit({
        originalContent: target.content,
        nextContent,
        nextSentences,
        editAnchor: anchor,
        editorCursorOffset: cursorBeforeSave,
        fallbackSentenceIndex: speech.currentIndex,
      });

      const preview = applyArticleEdits(target, nextTitle, nextContent, resumeIndex);
      if (!preview) return false;

      setArticles((prev) =>
        prev.map((a) =>
          a.id === articleId
            ? applyArticleEdits(a, nextTitle, nextContent, resumeIndex) ?? a
            : a
        )
      );
      editAnchorRef.current = null;
      initialEditAnchorRef.current = null;
      readerSelectionRef.current = null;
      editorCursorRef.current = null;

      if (playImmediately) {
        speech.stopAndPauseAt(preview.currentSentenceIndex);
        window.setTimeout(() => {
          speech.playFrom(preview.currentSentenceIndex);
        }, 60);
      } else {
        speech.stopAndPauseAt(preview.currentSentenceIndex);
      }
      return true;
    },
    [articles, speech]
  );

  const handleStartEditing = useCallback(() => {
    if (!activeArticle) return;
    if (speech.isPlaying && !speech.isPaused) {
      speech.pause();
    }

    const activeSelection =
      readerSelectionRef.current &&
      readerSelectionRef.current.articleId === activeArticle.id
        ? readerSelectionRef.current
        : null;

    let anchor: EditAnchor;
    if (activeSelection) {
      const sentenceOffset = findSentenceOffsetInContent(
        activeArticle.content,
        sentences,
        activeSelection.sentenceIndex
      );
      const anchorOffset = sentenceOffset
        ? Math.min(
            activeArticle.content.length,
            sentenceOffset.start + Math.max(0, activeSelection.offsetInSentence)
          )
        : 0;
      anchor = {
        hadSelection: true,
        anchorOffset,
        anchorSentenceIndex: activeSelection.sentenceIndex,
        anchorSentenceText: sentences[activeSelection.sentenceIndex]?.text ?? '',
      };
    } else {
      const targetIndex = Math.max(
        0,
        Math.min(speech.currentIndex, Math.max(0, sentences.length - 1))
      );
      const sentenceOffset = findSentenceOffsetInContent(
        activeArticle.content,
        sentences,
        targetIndex
      );
      anchor = {
        hadSelection: false,
        anchorOffset: sentenceOffset?.start ?? 0,
        anchorSentenceIndex: targetIndex,
        anchorSentenceText: sentences[targetIndex]?.text ?? '',
      };
    }

    editAnchorRef.current = anchor;
    initialEditAnchorRef.current = anchor;
    editorCursorRef.current = anchor.anchorOffset;
    setEditInitialCursorOffset(anchor.anchorOffset);
    readerSelectionRef.current = null;
    setDraftTitle(activeArticle.title);
    setDraftContent(activeArticle.content);
    setEditError(null);
    setSaveNotice(null);
    setActiveView('reader');
    setIsEditingArticle(true);
  }, [activeArticle, sentences, speech]);

  const handleCancelEditing = useCallback(() => {
    setIsEditingArticle(false);
    setEditError(null);
    editAnchorRef.current = null;
    initialEditAnchorRef.current = null;
    readerSelectionRef.current = null;
    editorCursorRef.current = null;
  }, []);

  const handleSaveCurrentDraft = useCallback(
    (playImmediately = false, overrideCursorOffset?: number): boolean => {
      if (!activeArticle) return false;
      if (!normalizeEditedText(draftContent)) {
        setEditError('Nội dung bài đọc không được để trống.');
        return false;
      }
      const ok = handleSaveArticleEdit(
        activeArticle.id,
        draftTitle,
        draftContent,
        playImmediately,
        overrideCursorOffset
      );
      if (!ok) {
        setEditError('Không thể lưu bài đọc. Vui lòng kiểm tra lại nội dung.');
        return false;
      }
      setIsEditingArticle(false);
      setEditError(null);
      setSaveNotice('Đã lưu nội dung chỉnh sửa vào thư viện.');
      return true;
    },
    [activeArticle, draftContent, draftTitle, handleSaveArticleEdit]
  );

  const handleDeleteArticle = useCallback(
    (id: string) => {
      setArticles((prev) => {
        if (prev.length <= 1) return prev;
        const nextList = prev.filter((a) => a.id !== id);
        if (id === activeArticleId && nextList[0]) {
          speech.stop();
          setActiveArticleId(nextList[0].id);
        }
        return nextList;
      });
    },
    [activeArticleId, speech]
  );

  const handleCycleSpeed = useCallback(() => {
    const steps = [0.8, 1.0, 1.25, 1.5, 1.75, 2.0];
    const currentIdx = steps.findIndex((s) => Math.abs(s - preferences.rate) < 0.06);
    const nextRate = steps[(currentIdx + 1) % steps.length];
    handleUpdatePreferences({ rate: nextRate });
  }, [handleUpdatePreferences, preferences.rate]);

  const handleAddRule = useCallback((rule: Omit<PronunciationRule, 'id'>) => {
    setRules((prev) => [{ ...rule, id: `rule-${Date.now()}` }, ...prev]);
  }, []);

  const handleToggleRule = useCallback((id: string) => {
    setRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  }, []);

  const handleDeleteRule = useCallback((id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const outerBgClass =
    preferences.theme === 'sepia'
      ? 'bg-[#F5EFE6] text-[#2D241E]'
      : preferences.theme === 'dark'
        ? 'bg-[#0B1120] text-slate-100'
        : 'bg-[#F8F9FA] text-slate-900';

  return (
    <div className={`min-h-screen transition-colors ${outerBgClass}`}>
      <TopNav
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenAddModal={() => setIsAddModalOpen(true)}
      />

      {activeView === 'reader' && activeArticle && (
        <ReaderView
          articles={articles}
          activeArticle={activeArticle}
          sentences={sentences}
          currentSentenceIndex={speech.currentIndex}
          isPlaying={speech.isPlaying}
          isPaused={speech.isPaused}
          isLoadingAudio={speech.isLoadingAudio}
          previewingVoiceId={speech.previewingVoiceId}
          ttsError={speech.ttsError}
          preferences={preferences}
          clonedVoices={clonedVoices}
          storedOfflineModels={speech.storedOfflineModels}
          offlineDownloadProgress={speech.offlineDownloadProgress}
          downloadingModelId={speech.downloadingModelId}
          offlineCacheProgress={speech.offlineCacheProgress}
          cachedSentenceCount={speech.cachedSentenceCount}
          sleepMode={speech.sleepMode}
          sleepRemainingSec={speech.sleepRemainingSec}
          exportProgress={speech.exportProgress}
          exportFormat={speech.exportFormat}
          mobileControlsOpen={mobileControlsOpen}
          onCloseMobileControls={() => setMobileControlsOpen(false)}
          onSelectArticle={(id) => handleOpenArticle(id, false)}
          onToggleFavorite={handleToggleFavorite}
          isEditing={isEditingArticle}
          editInitialCursorOffset={editInitialCursorOffset}
          draftTitle={draftTitle}
          draftContent={draftContent}
          editError={editError}
          saveNotice={saveNotice}
          onSelectionAnchorChange={handleSelectionAnchorChange}
          onEditorCursorChange={handleEditorCursorChange}
          onStartEdit={handleStartEditing}
          onDraftTitleChange={setDraftTitle}
          onDraftContentChange={(val) => {
            setDraftContent(val);
            if (editError) setEditError(null);
          }}
          onCompactDraftBlankLines={() => {
            setDraftContent((prev) => {
              if (editAnchorRef.current) {
                editAnchorRef.current = {
                  ...editAnchorRef.current,
                  anchorOffset: remapOffsetAfterCleanBlankLines(
                    prev,
                    editAnchorRef.current.anchorOffset
                  ),
                };
              }
              if (editorCursorRef.current !== null) {
                editorCursorRef.current = remapOffsetAfterCleanBlankLines(
                  prev,
                  editorCursorRef.current
                );
              }
              return cleanExtraBlankLines(prev);
            });
            setEditError(null);
          }}
          onResetDraft={() => {
            setDraftTitle(activeArticle.title);
            setDraftContent(activeArticle.content);
            editAnchorRef.current = initialEditAnchorRef.current;
            editorCursorRef.current = initialEditAnchorRef.current?.anchorOffset ?? 0;
            setEditError(null);
          }}
          onSaveEdit={handleSaveCurrentDraft}
          onCancelEdit={handleCancelEditing}
          onDismissSaveNotice={() => setSaveNotice(null)}
          onClickSentence={(idx) => speech.playFrom(idx)}
          onTogglePlayPause={speech.togglePlayPause}
          onStop={speech.stop}
          onUpdatePreferences={handleUpdatePreferences}
          onUpdateFilters={handleUpdateFilters}
          onPreviewVoice={speech.previewVoice}
          onOpenCloneModal={() => setIsCloneModalOpen(true)}
          onDeleteClonedVoice={(id) => {
            setClonedVoices((prev) => prev.filter((c) => c.id !== id));
            if (preferences.voiceId === id) {
              handleUpdatePreferences({ voiceId: 'mai-linh' });
            }
          }}
          onDownloadOfflinePack={speech.downloadOfflinePack}
          onDeleteOfflinePack={speech.deleteOfflinePack}
          onCacheArticleOffline={speech.cacheArticleOffline}
          onSpeakSelection={(text) => speech.speakCustomSnippet(text)}
          onAddSelectionToDictionary={(text) => {
            setDictPrefill(text);
            setActiveView('dictionary');
          }}
          onSetSleepMode={speech.setSleepMode}
          onExportWav={() => speech.exportWavFile(activeArticle.title)}
          onExportMp3={() => speech.exportMp3File(activeArticle.title)}
          onClearTtsError={speech.clearTtsError}
        />
      )}

      {activeView === 'library' && (
        <LibraryView
          articles={articles}
          activeArticleId={activeArticle?.id ?? ''}
          rate={preferences.rate}
          onOpenArticle={handleOpenArticle}
          onToggleFavorite={handleToggleFavorite}
          onDeleteArticle={handleDeleteArticle}
          onOpenAddModal={() => setIsAddModalOpen(true)}
        />
      )}

      {activeView === 'dictionary' && (
        <DictionaryView
          rules={rules}
          filters={preferences.filters}
          prefillPattern={dictPrefill}
          onAddRule={(rule) => {
            handleAddRule(rule);
            setDictPrefill('');
          }}
          onToggleRule={handleToggleRule}
          onDeleteRule={handleDeleteRule}
          onUpdateFilters={handleUpdateFilters}
          onSpeakSample={(text) => speech.speakCustomSnippet(text)}
        />
      )}

      {activeView === 'extension' && (
        <ExtensionView
          preferences={preferences}
          clonedVoices={clonedVoices}
          isPlaying={speech.isPlaying}
          isPaused={speech.isPaused}
          onUpdatePreferences={handleUpdatePreferences}
          onSpeakSnippet={(text, voiceId) => speech.speakCustomSnippet(text, voiceId)}
          onTogglePlayPause={speech.togglePlayPause}
          onStop={speech.stop}
          onImportSnippetToReader={(title, text) =>
            handleAddArticle(
              { title, source: 'Extension Sandbox', category: 'Tin tức', content: text },
              true
            )
          }
        />
      )}

      <PlayerBar
        articleTitle={activeArticle?.title ?? ''}
        currentSentenceIndex={speech.currentIndex}
        totalSentences={sentences.length}
        isPlaying={speech.isPlaying}
        isPaused={speech.isPaused}
        isLoadingAudio={speech.isLoadingAudio}
        preferences={preferences}
        clonedVoices={clonedVoices}
        sleepMode={speech.sleepMode}
        sleepRemainingSec={speech.sleepRemainingSec}
        showEditControl={activeView === 'reader' && Boolean(activeArticle)}
        isEditing={isEditingArticle}
        onStartEdit={handleStartEditing}
        onSaveEdit={() => handleSaveCurrentDraft(false)}
        onTogglePlayPause={() =>
          isEditingArticle ? handleSaveCurrentDraft(true) : speech.togglePlayPause()
        }
        onPrev={speech.prevSentence}
        onNext={speech.nextSentence}
        onStop={speech.stop}
        onCycleSpeed={handleCycleSpeed}
        onToggleAutoScroll={() =>
          handleUpdatePreferences({ autoScroll: !preferences.autoScroll })
        }
        onOpenMobileControls={
          activeView === 'reader' ? () => setMobileControlsOpen(true) : undefined
        }
        onSeekSentence={(idx) => speech.playFrom(idx)}
      />

      <AddArticleModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAddArticle={handleAddArticle}
      />

      <VoiceCloneModal
        isOpen={isCloneModalOpen}
        defaultModelId={preferences.offlineModelId}
        onClose={() => setIsCloneModalOpen(false)}
        onSaveClonedVoice={(voice) => {
          setClonedVoices((prev) => [voice, ...prev]);
          handleUpdatePreferences({
            voiceId: voice.id,
            engine: 'offline-clone',
            offlineModelId: voice.baseModelId,
          });
        }}
      />
    </div>
  );
}
