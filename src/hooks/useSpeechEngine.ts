import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveActiveVoiceDisplay, VIETNAMESE_VOICES } from '../data/voices';
import type {
  ClonedVoiceProfile,
  OfflinePiperModelId,
  PronunciationRule,
  ReaderPreferences,
  SentenceItem,
  VoiceId,
} from '../types/reader';
import {
  buildAudioCacheKey,
  countCachedSentences,
  getCachedSentenceAudio,
  putCachedSentenceAudio,
} from '../utils/offlineAudioCache';
import {
  downloadAndWarmOfflineModel,
  getStoredOfflineModels,
  normalizeOfflineModelId,
  removeOfflineModel,
  synthesizeOfflineClonedWav,
  type OfflineDownloadProgress,
} from '../utils/offlineVoiceEngine';
import { applyPronunciationRules, splitIntoSentences } from '../utils/textProcessor';
import { convertWavToMp3 } from '../utils/mp3Encoder';
import { mergeWavBuffers } from '../utils/wavBuilder';

export type SleepTimerMode = number | 'end-of-article' | null;

interface UseSpeechEngineOptions {
  sentences: SentenceItem[];
  preferences: ReaderPreferences;
  rules: PronunciationRule[];
  clonedVoices: ClonedVoiceProfile[];
  initialSentenceIndex: number;
  onSentenceIndexChange: (index: number) => void;
  onArticleCompleted: () => void;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function useSpeechEngine({
  sentences,
  preferences,
  rules,
  clonedVoices,
  initialSentenceIndex,
  onSentenceIndexChange,
  onArticleCompleted,
}: UseSpeechEngineOptions) {
  const [currentIndex, setCurrentIndex] = useState<number>(initialSentenceIndex);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [sleepMode, setSleepMode] = useState<SleepTimerMode>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(null);
  const [exportFormat, setExportFormat] = useState<'wav' | 'mp3' | null>(null);
  const [offlineCacheProgress, setOfflineCacheProgress] = useState<{ current: number; total: number } | null>(null);
  const [cachedSentenceCount, setCachedSentenceCount] = useState<number>(0);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<VoiceId | null>(null);
  const [storedOfflineModels, setStoredOfflineModels] = useState<OfflinePiperModelId[]>([]);
  const [offlineDownloadProgress, setOfflineDownloadProgress] = useState<OfflineDownloadProgress | null>(null);
  const [downloadingModelId, setDownloadingModelId] = useState<OfflinePiperModelId | null>(null);

  const runIdRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const cacheRef = useRef<Map<string, Uint8Array>>(new Map());
  const pauseResolveRef = useRef<(() => void) | null>(null);
  const activeUtteranceResolveRef = useRef<(() => void) | null>(null);
  const abortedForPauseRef = useRef(false);
  const isPausedRef = useRef(false);
  const prefsRef = useRef(preferences);
  const rulesRef = useRef(rules);
  const sentencesRef = useRef(sentences);
  const clonedVoicesRef = useRef(clonedVoices);
  const storedModelsRef = useRef(storedOfflineModels);
  const sessionGeminiModelRef = useRef<string | null>(null);

  prefsRef.current = preferences;
  rulesRef.current = rules;
  sentencesRef.current = sentences;
  clonedVoicesRef.current = clonedVoices;
  storedModelsRef.current = storedOfflineModels;

  useEffect(() => {
    setCurrentIndex(initialSentenceIndex);
  }, [initialSentenceIndex]);

  const refreshStoredModels = useCallback(async () => {
    const models = await getStoredOfflineModels();
    setStoredOfflineModels(models);
    return models;
  }, []);

  useEffect(() => {
    refreshStoredModels();
  }, [refreshStoredModels]);

  const refreshArticleCacheCount = useCallback(async () => {
    if (!sentences.length) {
      setCachedSentenceCount(0);
      return;
    }
    const keys = sentences
      .map((s) =>
        applyPronunciationRules(s.text, rules, preferences.filters).trim()
      )
      .filter(Boolean)
      .map((spoken) =>
        buildAudioCacheKey(
          preferences.engine === 'gemini' ? 'gemini' : 'offline-clone',
          preferences.voiceId,
          preferences.offlineModelId,
          spoken
        )
      );
    const hits = await countCachedSentences(keys);
    setCachedSentenceCount(hits);
  }, [
    preferences.engine,
    preferences.filters,
    preferences.offlineModelId,
    preferences.voiceId,
    rules,
    sentences,
  ]);

  useEffect(() => {
    refreshArticleCacheCount();
  }, [refreshArticleCacheCount]);

  const revokeActiveAudioUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    isPausedRef.current = false;
    abortedForPauseRef.current = false;
    setIsPlaying(false);
    setIsPaused(false);
    setIsLoadingAudio(false);
    setPreviewingVoiceId(null);

    if (pauseResolveRef.current) {
      pauseResolveRef.current();
      pauseResolveRef.current = null;
    }

    if (activeUtteranceResolveRef.current) {
      const res = activeUtteranceResolveRef.current;
      activeUtteranceResolveRef.current = null;
      res();
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    revokeActiveAudioUrl();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
      window.speechSynthesis.cancel();
    }
  }, [revokeActiveAudioUrl]);

  const getPlaybackRateForVoice = useCallback((voiceId: VoiceId) => {
    const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
    const baseRate = prefsRef.current.rate;
    if (resolved.clonedProfile) {
      return Math.max(0.5, Math.min(3, baseRate * resolved.clonedProfile.rateMultiplier));
    }
    if (prefsRef.current.engine === 'offline-clone') {
      return Math.max(0.5, Math.min(3, baseRate + resolved.presetProfile.cloneRateOffset));
    }
    return Math.max(0.5, Math.min(3, baseRate));
  }, []);

  // Update active audio playback rate & volume dynamically without restarting sentence
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = getPlaybackRateForVoice(preferences.voiceId);
      audioRef.current.volume = Math.max(0, Math.min(1, preferences.volume));
    }
  }, [getPlaybackRateForVoice, preferences.rate, preferences.voiceId, preferences.volume]);

  // Sleep timer countdown
  useEffect(() => {
    if (typeof sleepMode !== 'number') {
      setSleepRemainingSec(null);
      return;
    }
    setSleepRemainingSec(sleepMode * 60);
    const interval = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          stop();
          setSleepMode(null);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [sleepMode, stop]);

  // Cleanup on unmount
  useEffect(() => stop, [stop]);

  const downloadOfflinePack = useCallback(
    async (modelId: OfflinePiperModelId) => {
      if (downloadingModelId) return;
      setTtsError(null);
      setDownloadingModelId(modelId);
      setOfflineDownloadProgress({ percent: 2, stage: 'downloading' });
      try {
        await downloadAndWarmOfflineModel(modelId, (p) => setOfflineDownloadProgress(p));
        await refreshStoredModels();
      } catch (err) {
        setTtsError(
          err instanceof Error
            ? err.message
            : 'Không tải được gói giọng Clone Offline. Vui lòng kiểm tra kết nối mạng.'
        );
      } finally {
        setDownloadingModelId(null);
        setOfflineDownloadProgress(null);
      }
    },
    [downloadingModelId, refreshStoredModels]
  );

  const deleteOfflinePack = useCallback(
    async (modelId: OfflinePiperModelId) => {
      await removeOfflineModel(modelId);
      await refreshStoredModels();
    },
    [refreshStoredModels]
  );

  const fetchGeminiAudioBytes = useCallback(
    async (spokenText: string, voiceId: VoiceId): Promise<Uint8Array> => {
      const cacheKey = buildAudioCacheKey('gemini', voiceId, 'cloud', spokenText);
      const memCached = cacheRef.current.get(cacheKey);
      if (memCached) return memCached;

      const idbCached = await getCachedSentenceAudio(cacheKey);
      if (idbCached) {
        cacheRef.current.set(cacheKey, idbCached);
        return idbCached;
      }

      const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: spokenText,
          voiceId: resolved.presetProfile.id,
          preferredModel: sessionGeminiModelRef.current || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || `Lỗi máy chủ TTS (${res.status})`);
      }
      if (typeof data.modelUsed === 'string' && data.modelUsed) {
        sessionGeminiModelRef.current = data.modelUsed;
      }

      const bytes = base64ToUint8Array(data.audioBase64);
      if (cacheRef.current.size > 40) {
        const firstKey = cacheRef.current.keys().next().value;
        if (firstKey) cacheRef.current.delete(firstKey);
      }
      cacheRef.current.set(cacheKey, bytes);
      putCachedSentenceAudio(cacheKey, bytes).catch(() => {});
      return bytes;
    },
    []
  );

  const synthesizeOfflineBytes = useCallback(
    async (spokenText: string, voiceId: VoiceId): Promise<Uint8Array> => {
      const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
      const preferredModel = resolved.presetProfile.preferredOfflineModelId;
      let modelId: OfflinePiperModelId = normalizeOfflineModelId(
        resolved.clonedProfile?.baseModelId ??
          preferredModel ??
          prefsRef.current.offlineModelId
      );
      let fallbackShift = 0;

      if (
        !resolved.clonedProfile &&
        preferredModel &&
        typeof navigator !== 'undefined' &&
        !navigator.onLine &&
        !storedModelsRef.current.includes(preferredModel) &&
        storedModelsRef.current.length > 0
      ) {
        const langPrefix = preferredModel.startsWith('en_') ? 'en_' : 'vi_';
        const sameLangStored = storedModelsRef.current.find((m) => m.startsWith(langPrefix));
        modelId = normalizeOfflineModelId(sameLangStored ?? storedModelsRef.current[0]);
        if (modelId === 'vi_VN-vais1000-medium' || modelId === 'vi_VN-hoaimy-medium') {
          if (resolved.presetProfile.id === 'nam-minh') fallbackShift = -3.2;
          if (resolved.presetProfile.id === 'minh-quang') fallbackShift = -4.2;
        }
      }

      const cacheKey = buildAudioCacheKey('offline-clone', voiceId, modelId, spokenText);
      const memCached = cacheRef.current.get(cacheKey);
      if (memCached) return memCached;

      const idbCached = await getCachedSentenceAudio(cacheKey);
      if (idbCached) {
        cacheRef.current.set(cacheKey, idbCached);
        return idbCached;
      }

      const cloneParams = resolved.clonedProfile
        ? {
            pitchSemitones: resolved.clonedProfile.pitchSemitones,
            warmthDb: resolved.clonedProfile.warmthDb,
            clarityDb: resolved.clonedProfile.clarityDb,
          }
        : {
            pitchSemitones: resolved.presetProfile.cloneSemitones + fallbackShift,
            warmthDb: resolved.presetProfile.cloneWarmthDb,
            clarityDb: resolved.presetProfile.cloneClarityDb,
          };

      const wavBytes = await synthesizeOfflineClonedWav(
        spokenText,
        modelId,
        cloneParams,
        (prog) => {
          setOfflineDownloadProgress(prog);
          setDownloadingModelId(modelId);
        }
      );

      setDownloadingModelId(null);
      setOfflineDownloadProgress(null);
      refreshStoredModels().catch(() => {});

      if (cacheRef.current.size > 40) {
        const firstKey = cacheRef.current.keys().next().value;
        if (firstKey) cacheRef.current.delete(firstKey);
      }
      cacheRef.current.set(cacheKey, wavBytes);
      putCachedSentenceAudio(cacheKey, wavBytes).catch(() => {});
      return wavBytes;
    },
    [refreshStoredModels]
  );

  const playWavBytes = useCallback(
    async (wavBytes: Uint8Array, voiceId: VoiceId, myRunId: number): Promise<void> => {
      if (myRunId !== runIdRef.current || abortedForPauseRef.current) return;

      const blob = new Blob([wavBytes.slice().buffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      revokeActiveAudioUrl();
      activeObjectUrlRef.current = url;

      await new Promise<void>((resolve, reject) => {
        const audio = new Audio(url);
        audio.playbackRate = getPlaybackRateForVoice(voiceId);
        audio.volume = Math.max(0, Math.min(1, prefsRef.current.volume));
        audioRef.current = audio;

        audio.onended = () => {
          if (audioRef.current === audio) audioRef.current = null;
          revokeActiveAudioUrl();
          resolve();
        };
        audio.onerror = () => {
          if (audioRef.current === audio) audioRef.current = null;
          revokeActiveAudioUrl();
          reject(new Error('Không thể phát tệp âm thanh WAV.'));
        };

        audio.play().catch((err) => {
          if (audioRef.current === audio) audioRef.current = null;
          revokeActiveAudioUrl();
          reject(err instanceof Error ? err : new Error('Trình duyệt chặn tự động phát âm thanh.'));
        });
      });
    },
    [getPlaybackRateForVoice, revokeActiveAudioUrl]
  );

  const waitIfPaused = useCallback(async (myRunId: number) => {
    if (!isPausedRef.current || myRunId !== runIdRef.current) return;
    await new Promise<void>((resolve) => {
      pauseResolveRef.current = resolve;
    });
  }, []);

  const waitForVoicesByLang = useCallback(
    (targetLang: 'vi-VN' | 'en-US' | 'en-GB'): Promise<SpeechSynthesisVoice[]> => {
      const matchesLang = (v: SpeechSynthesisVoice) => {
        const lang = (v.lang || '').toLowerCase();
        const name = (v.name || '').toLowerCase();
        if (targetLang === 'en-GB') {
          return (
            lang === 'en-gb' ||
            lang === 'en_gb' ||
            lang.startsWith('en-gb') ||
            name.includes('british') ||
            name.includes('uk english') ||
            name.includes('libby') ||
            name.includes('sonia') ||
            name.includes('george') ||
            name.includes('hazel') ||
            name.includes('daniel')
          );
        }
        if (targetLang === 'en-US') {
          return lang === 'en-us' || lang === 'en_us' || lang.startsWith('en-us') || lang === 'en';
        }
        return (
          lang === 'vi' ||
          lang.startsWith('vi-') ||
          lang.startsWith('vi_') ||
          name.includes('vietnam') ||
          name.includes('tiếng việt') ||
          name.includes('tieng viet') ||
          name.includes('hoaimy') ||
          name.includes('namminh')
        );
      };
      const collectWithFallback = () => {
        const all = window.speechSynthesis.getVoices();
        const strict = all.filter(matchesLang);
        if (strict.length > 0 || targetLang !== 'en-GB') return strict;
        return all.filter((v) => {
          const lang = (v.lang || '').toLowerCase();
          return lang.startsWith('en-') || lang === 'en';
        });
      };
      return new Promise((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve([]);
          return;
        }
        const existing = collectWithFallback();
        if (existing.length > 0) {
          resolve(existing);
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.speechSynthesis.removeEventListener('voiceschanged', finish);
          resolve(collectWithFallback());
        };
        window.speechSynthesis.addEventListener('voiceschanged', finish);
        window.setTimeout(finish, 800);
      });
    },
    []
  );

  const speakSingleWithBrowser = useCallback(
    async (spokenText: string, voiceId: VoiceId, myRunId: number): Promise<void> => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        throw new Error('Trình duyệt của bạn không hỗ trợ Web Speech API.');
      }
      const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
      const targetLang = resolved.presetProfile.lang || 'vi-VN';
      const langVoices = await waitForVoicesByLang(targetLang);
      if (myRunId !== runIdRef.current || abortedForPauseRef.current) return;

      if (langVoices.length === 0) {
        throw new Error(
          targetLang === 'en-GB' || targetLang === 'en-US'
            ? `Trình duyệt chưa có giọng tiếng Anh (${targetLang}) hệ thống. Hãy chọn "Clone Offline" hoặc "AI Gemini".`
            : 'Trình duyệt chưa có giọng tiếng Việt hệ thống. Hãy chọn "Giọng Clone Offline" để đọc không cần mạng.'
        );
      }

      await new Promise<void>((resolve, reject) => {
        if (myRunId !== runIdRef.current) {
          resolve();
          return;
        }

        const utter = new SpeechSynthesisUtterance(spokenText);
        const wantFemale = resolved.presetProfile.gender === 'female';
        const genderMatches = langVoices.filter((v) => {
          const n = (v.name || '').toLowerCase();
          const isF =
            n.includes('female') ||
            n.includes('hoaimy') ||
            n.includes('hoai my') ||
            n.includes('aria') ||
            n.includes('jenny') ||
            n.includes('ava') ||
            n.includes('emily') ||
            n.includes('emma') ||
            n.includes('charlotte') ||
            n.includes('libby') ||
            n.includes('sonia') ||
            n.includes('hazel') ||
            n.includes('lily') ||
            n.includes('ana') ||
            n.includes('zira') ||
            n.includes('samantha');
          const isM =
            n.includes('male') ||
            n.includes('namminh') ||
            n.includes('nam minh') ||
            n.includes('guy') ||
            n.includes('andrew') ||
            n.includes('ryan') ||
            n.includes('oliver') ||
            n.includes('george') ||
            n.includes('daniel') ||
            n.includes('christopher') ||
            n.includes('david') ||
            n.includes('mark');
          return wantFemale ? isF || !isM : isM || !isF;
        });
        const pool = genderMatches.length ? genderMatches : langVoices;
        const voiceIndex = VIETNAMESE_VOICES.filter((v) => v.lang === targetLang).findIndex(
          (v) => v.id === resolved.presetProfile.id
        );
        const chosen = pool[Math.max(0, voiceIndex) % pool.length];
        const isOnlineNeural = chosen && chosen.localService === false;

        utter.voice = chosen;
        utter.lang = targetLang;

        const pitchFactor = resolved.clonedProfile
          ? Math.pow(2, resolved.clonedProfile.pitchSemitones / 12)
          : resolved.presetProfile.browserPitch;
        utter.pitch = isOnlineNeural
          ? 1.0
          : Math.max(0.5, Math.min(2.0, prefsRef.current.pitch * pitchFactor));
        utter.rate = Math.max(
          0.5,
          Math.min(2.5, prefsRef.current.rate + (isOnlineNeural ? 0 : resolved.presetProfile.browserRateOffset))
        );
        utter.volume = Math.max(0, Math.min(1, prefsRef.current.volume));

        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          activeUtteranceResolveRef.current = null;
          resolve();
        };

        activeUtteranceResolveRef.current = finish;
        utter.onend = finish;
        utter.onerror = (ev) => {
          if (done) return;
          done = true;
          activeUtteranceResolveRef.current = null;
          if (ev.error === 'interrupted' || ev.error === 'canceled') {
            resolve();
          } else {
            reject(new Error(`Lỗi giọng trình duyệt: ${ev.error}`));
          }
        };

        window.speechSynthesis.speak(utter);
      });
    },
    [waitForVoicesByLang]
  );

  const speakSingleWithOfflineClone = useCallback(
    async (spokenText: string, voiceId: VoiceId, myRunId: number): Promise<void> => {
      setIsLoadingAudio(true);
      const wavBytes = await synthesizeOfflineBytes(spokenText, voiceId);
      setIsLoadingAudio(false);
      if (myRunId !== runIdRef.current || abortedForPauseRef.current) return;
      await playWavBytes(wavBytes, voiceId, myRunId);
    },
    [playWavBytes, synthesizeOfflineBytes]
  );

  const speakSingleWithGemini = useCallback(
    async (spokenText: string, voiceId: VoiceId, myRunId: number): Promise<void> => {
      setIsLoadingAudio(true);
      try {
        const wavBytes = await fetchGeminiAudioBytes(spokenText, voiceId);
        setIsLoadingAudio(false);
        if (myRunId !== runIdRef.current || abortedForPauseRef.current) return;
        await playWavBytes(wavBytes, voiceId, myRunId);
      } catch (err) {
        setIsLoadingAudio(false);
        // Seamless offline auto-fallback when network is unavailable
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          if (storedModelsRef.current.length > 0) {
            await speakSingleWithOfflineClone(spokenText, voiceId, myRunId);
            return;
          }
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
            const targetLang = resolved.presetProfile.lang || 'vi-VN';
            const voices = await waitForVoicesByLang(targetLang);
            if (voices.length > 0) {
              await speakSingleWithBrowser(spokenText, voiceId, myRunId);
              return;
            }
          }
        }
        throw err;
      }
    },
    [
      fetchGeminiAudioBytes,
      playWavBytes,
      speakSingleWithBrowser,
      speakSingleWithOfflineClone,
      waitForVoicesByLang,
    ]
  );

  const speakByActiveEngine = useCallback(
    async (
      spokenText: string,
      voiceId: VoiceId,
      myRunId: number,
      overrideEngine?: ReaderPreferences['engine']
    ): Promise<void> => {
      const engine = overrideEngine ?? prefsRef.current.engine;
      if (engine === 'offline-clone') {
        await speakSingleWithOfflineClone(spokenText, voiceId, myRunId);
      } else if (engine === 'gemini') {
        await speakSingleWithGemini(spokenText, voiceId, myRunId);
      } else {
        await speakSingleWithBrowser(spokenText, voiceId, myRunId);
      }
    },
    [speakSingleWithBrowser, speakSingleWithGemini, speakSingleWithOfflineClone]
  );

  const playFrom = useCallback(
    async (startIndex: number) => {
      const list = sentencesRef.current;
      if (!list.length) return;

      stop();
      sessionGeminiModelRef.current = null;
      const myRun = runIdRef.current;
      const lockedVoiceId = prefsRef.current.voiceId;
      const lockedEngine = prefsRef.current.engine;
      const safeStart = Math.max(0, Math.min(startIndex, list.length - 1));
      setIsPlaying(true);
      setIsPaused(false);
      setTtsError(null);

      let idx = safeStart;
      while (myRun === runIdRef.current && idx < list.length) {
        await waitIfPaused(myRun);
        if (myRun !== runIdRef.current) break;

        abortedForPauseRef.current = false;
        setCurrentIndex(idx);
        onSentenceIndexChange(idx);

        const rawSentence = list[idx].text;
        const spokenText = applyPronunciationRules(
          rawSentence,
          rulesRef.current,
          prefsRef.current.filters
        );

        if (spokenText.trim()) {
          // Pre-fetch / pre-synthesize next sentence in background with same locked voice
          if (idx + 1 < list.length && lockedEngine !== 'browser') {
            const nextSpoken = applyPronunciationRules(
              list[idx + 1].text,
              rulesRef.current,
              prefsRef.current.filters
            );
            if (nextSpoken.trim()) {
              if (lockedEngine === 'gemini') {
                fetchGeminiAudioBytes(nextSpoken, lockedVoiceId).catch(() => {});
              } else if (storedModelsRef.current.length > 0) {
                synthesizeOfflineBytes(nextSpoken, lockedVoiceId).catch(() => {});
              }
            }
          }

          try {
            await speakByActiveEngine(spokenText, lockedVoiceId, myRun, lockedEngine);
          } catch (err) {
            if (myRun !== runIdRef.current) break;
            if (abortedForPauseRef.current) continue;
            const msg = err instanceof Error ? err.message : 'Lỗi phát âm thanh.';
            setTtsError(msg);
            setIsPlaying(false);
            setIsLoadingAudio(false);
            return;
          }
        }

        if (myRun !== runIdRef.current) break;
        if (abortedForPauseRef.current) continue;
        const pauseMs = prefsRef.current.filters.pauseBetweenSentencesMs;
        if (pauseMs > 0 && idx + 1 < list.length) {
          await new Promise<void>((r) => window.setTimeout(r, pauseMs));
        }
        idx += 1;
      }

      if (myRun === runIdRef.current) {
        setIsPlaying(false);
        setIsPaused(false);
        setIsLoadingAudio(false);
        onArticleCompleted();
        refreshArticleCacheCount().catch(() => {});
        if (sleepMode === 'end-of-article') {
          setSleepMode(null);
        }
      }
    },
    [
      fetchGeminiAudioBytes,
      onArticleCompleted,
      onSentenceIndexChange,
      refreshArticleCacheCount,
      sleepMode,
      speakByActiveEngine,
      stop,
      synthesizeOfflineBytes,
      waitIfPaused,
    ]
  );

  const pause = useCallback(() => {
    if (!isPlaying || isPausedRef.current) return;
    isPausedRef.current = true;
    abortedForPauseRef.current = true;
    setIsPaused(true);
    setIsLoadingAudio(false);
    if (audioRef.current) {
      audioRef.current.pause();
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
      window.speechSynthesis.cancel();
      if (activeUtteranceResolveRef.current) {
        const res = activeUtteranceResolveRef.current;
        activeUtteranceResolveRef.current = null;
        res();
      }
    }
  }, [isPlaying]);

  const stopAndPauseAt = useCallback(
    (resumeIndex: number) => {
      stop();
      setCurrentIndex(resumeIndex);
      setIsPaused(true);
    },
    [stop]
  );

  const togglePlayPause = useCallback(() => {
    if (!isPlaying) {
      playFrom(currentIndex);
      return;
    }

    if (isPausedRef.current) {
      isPausedRef.current = false;
      abortedForPauseRef.current = false;
      setIsPaused(false);
      if (pauseResolveRef.current) {
        pauseResolveRef.current();
        pauseResolveRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.play().catch(() => {});
      }
    } else {
      pause();
    }
  }, [currentIndex, isPlaying, pause, playFrom]);

  const nextSentence = useCallback(() => {
    const next = Math.min(sentencesRef.current.length - 1, currentIndex + 1);
    setCurrentIndex(next);
    onSentenceIndexChange(next);
    if (isPlaying) {
      playFrom(next);
    }
  }, [currentIndex, isPlaying, onSentenceIndexChange, playFrom]);

  const prevSentence = useCallback(() => {
    const prev = Math.max(0, currentIndex - 1);
    setCurrentIndex(prev);
    onSentenceIndexChange(prev);
    if (isPlaying) {
      playFrom(prev);
    }
  }, [currentIndex, isPlaying, onSentenceIndexChange, playFrom]);

  const previewVoice = useCallback(
    async (voiceId: VoiceId) => {
      stop();
      sessionGeminiModelRef.current = null;
      const myRun = runIdRef.current;
      const resolved = resolveActiveVoiceDisplay(voiceId, clonedVoicesRef.current);
      const sampleText = resolved.isCloned
        ? `Xin chào, đây là giọng đọc clone ${resolved.name} đang hoạt động hoàn toàn ngoại tuyến.`
        : resolved.presetProfile.sampleText;

      setPreviewingVoiceId(voiceId);
      setTtsError(null);
      try {
        await speakByActiveEngine(sampleText, voiceId, myRun);
      } catch (err) {
        if (myRun === runIdRef.current) {
          setTtsError(err instanceof Error ? err.message : 'Không thể phát thử giọng đọc.');
        }
      } finally {
        if (myRun === runIdRef.current) {
          setPreviewingVoiceId(null);
          setIsLoadingAudio(false);
        }
      }
    },
    [speakByActiveEngine, stop]
  );

  const speakCustomSnippet = useCallback(
    async (rawText: string, overrideVoiceId?: VoiceId) => {
      const clean = rawText.trim();
      if (!clean) return;
      stop();
      sessionGeminiModelRef.current = null;
      const myRun = runIdRef.current;
      const snippetSentences = splitIntoSentences(clean);
      const parts = snippetSentences.length ? snippetSentences.map((s) => s.text) : [clean];

      setIsPlaying(true);
      setIsPaused(false);
      setTtsError(null);
      const voiceToUse = overrideVoiceId ?? prefsRef.current.voiceId;
      const engineToUse = prefsRef.current.engine;

      let idx = 0;
      try {
        while (myRun === runIdRef.current && idx < parts.length) {
          await waitIfPaused(myRun);
          if (myRun !== runIdRef.current) break;

          abortedForPauseRef.current = false;
          const spoken = applyPronunciationRules(
            parts[idx],
            rulesRef.current,
            prefsRef.current.filters
          );

          if (spoken.trim()) {
            try {
              await speakByActiveEngine(spoken, voiceToUse, myRun, engineToUse);
            } catch (err) {
              if (myRun !== runIdRef.current) break;
              if (abortedForPauseRef.current) continue;
              throw err;
            }
          }

          if (myRun !== runIdRef.current) break;
          if (abortedForPauseRef.current) continue;
          idx += 1;
        }
      } catch (err) {
        if (myRun === runIdRef.current) {
          setTtsError(err instanceof Error ? err.message : 'Không thể đọc đoạn đã chọn.');
        }
      } finally {
        if (myRun === runIdRef.current) {
          setIsPlaying(false);
          setIsPaused(false);
          setIsLoadingAudio(false);
        }
      }
    },
    [speakByActiveEngine, stop, waitIfPaused]
  );

  const cacheArticleOffline = useCallback(async () => {
    const list = sentencesRef.current;
    if (!list.length || offlineCacheProgress) return;
    setTtsError(null);
    setOfflineCacheProgress({ current: 0, total: list.length });
    try {
      for (let i = 0; i < list.length; i += 1) {
        const spoken = applyPronunciationRules(
          list[i].text,
          rulesRef.current,
          prefsRef.current.filters
        );
        if (spoken.trim()) {
          if (prefsRef.current.engine === 'gemini') {
            await fetchGeminiAudioBytes(spoken, prefsRef.current.voiceId);
          } else {
            await synthesizeOfflineBytes(spoken, prefsRef.current.voiceId);
          }
        }
        setOfflineCacheProgress({ current: i + 1, total: list.length });
      }
      await refreshArticleCacheCount();
    } catch (err) {
      setTtsError(
        err instanceof Error ? err.message : 'Không thể lưu âm thanh bài viết để nghe ngoại tuyến.'
      );
    } finally {
      setOfflineCacheProgress(null);
    }
  }, [fetchGeminiAudioBytes, offlineCacheProgress, refreshArticleCacheCount, synthesizeOfflineBytes]);

  const exportAudioFile = useCallback(
    async (articleTitle: string, format: 'wav' | 'mp3') => {
      const list = sentencesRef.current;
      if (!list.length || exportProgress) return;
      setTtsError(null);
      setExportFormat(format);
      setExportProgress({ current: 0, total: list.length });

      try {
        const buffers: Uint8Array[] = [];
        const lockedVoiceId = prefsRef.current.voiceId;
        const lockedEngine = prefsRef.current.engine;
        for (let i = 0; i < list.length; i += 1) {
          const spoken = applyPronunciationRules(
            list[i].text,
            rulesRef.current,
            prefsRef.current.filters
          );
          if (spoken.trim()) {
            const bytes =
              lockedEngine === 'gemini'
                ? await fetchGeminiAudioBytes(spoken, lockedVoiceId)
                : await synthesizeOfflineBytes(spoken, lockedVoiceId);
            buffers.push(bytes);
          }
          setExportProgress({ current: i + 1, total: list.length });
        }

        if (!buffers.length) {
          throw new Error('Không có nội dung văn bản để xuất âm thanh.');
        }

        const mergedWav = mergeWavBuffers(buffers);
        const outputBytes = format === 'mp3' ? convertWavToMp3(mergedWav, 128) : mergedWav;
        const mimeType = format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
        const blob = new Blob([outputBytes.slice().buffer], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName = articleTitle
          .toLowerCase()
          .replace(/[^a-z0-9\u00C0-\u1EF9]+/gi, '-')
          .replace(/^-|-$/g, '');
        a.href = url;
        a.download = `${safeName || 'voice-vn-audio'}.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (err) {
        setTtsError(
          err instanceof Error
            ? err.message
            : `Lỗi khi xuất tệp âm thanh ${format.toUpperCase()}.`
        );
      } finally {
        setExportProgress(null);
        setExportFormat(null);
      }
    },
    [exportProgress, fetchGeminiAudioBytes, synthesizeOfflineBytes]
  );

  const exportWavFile = useCallback(
    (articleTitle: string) => exportAudioFile(articleTitle, 'wav'),
    [exportAudioFile]
  );

  const exportMp3File = useCallback(
    (articleTitle: string) => exportAudioFile(articleTitle, 'mp3'),
    [exportAudioFile]
  );

  return {
    currentIndex,
    setCurrentIndex,
    isPlaying,
    isPaused,
    isLoadingAudio,
    ttsError,
    clearTtsError: () => setTtsError(null),
    sleepMode,
    setSleepMode,
    sleepRemainingSec,
    exportProgress,
    exportFormat,
    offlineCacheProgress,
    cachedSentenceCount,
    previewingVoiceId,
    storedOfflineModels,
    offlineDownloadProgress,
    downloadingModelId,
    downloadOfflinePack,
    deleteOfflinePack,
    cacheArticleOffline,
    playFrom,
    pause,
    stopAndPauseAt,
    togglePlayPause,
    stop,
    nextSentence,
    prevSentence,
    previewVoice,
    speakCustomSnippet,
    exportWavFile,
    exportMp3File,
  };
}
