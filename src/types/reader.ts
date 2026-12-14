export type PresetVoiceId =
  | 'mai-linh'
  | 'ngoc-ha'
  | 'minh-quan'
  | 'gia-bao'
  | 'hoang-dung'
  | 'nam-minh'
  | 'minh-quang'
  | 'hoai-my'
  | 'us-female'
  | 'us-male'
  | 'gb-female'
  | 'gb-male'
  | 'us-boy'
  | 'us-girl';

export type VoiceId = string;

export type GeminiVoiceName = 'Kore' | 'Zephyr' | 'Charon' | 'Puck' | 'Fenrir';

export type OfflinePiperModelId =
  | 'vi_VN-vais1000-medium'
  | 'vi_VN-namminh-medium'
  | 'vi_VN-minhquang-medium'
  | 'vi_VN-hoaimy-medium'
  | 'vi_VN-vivos-x_low'
  | 'en_US-amy-medium'
  | 'en_US-ryan-medium'
  | 'en_GB-alba-medium'
  | 'en_GB-alan-medium';

export type TTSEngine = 'offline-clone' | 'gemini' | 'browser';

export type ReaderTheme = 'light' | 'sepia' | 'dark';

export type ReaderFont = 'serif' | 'sans';

export type AppView = 'reader' | 'library' | 'dictionary' | 'extension';

export interface VoiceProfile {
  id: PresetVoiceId;
  name: string;
  lang: 'vi-VN' | 'en-US' | 'en-GB';
  gender: 'female' | 'male';
  ageGroup: 'adult' | 'child';
  voiceSeed: number;
  regionLabel: string;
  styleTag: string;
  description: string;
  geminiVoice: GeminiVoiceName;
  speechStyle: string;
  browserPitch: number;
  browserRateOffset: number;
  preferredOfflineModelId?: OfflinePiperModelId;
  cloneSemitones: number;
  cloneWarmthDb: number;
  cloneClarityDb: number;
  cloneRateOffset: number;
  sampleText: string;
}

export interface ClonedVoiceProfile {
  id: string;
  name: string;
  baseModelId: OfflinePiperModelId;
  pitchSemitones: number;
  warmthDb: number;
  clarityDb: number;
  rateMultiplier: number;
  measuredF0Hz: number;
  sourceLabel: string;
  createdAt: number;
}

export interface PronunciationRule {
  id: string;
  pattern: string;
  replacement: string;
  isRegex: boolean;
  caseSensitive: boolean;
  enabled: boolean;
  note?: string;
}

export interface SpeechFilters {
  skipUrls: boolean;
  skipCitations: boolean;
  skipParentheses: boolean;
  pauseBetweenSentencesMs: number;
}

export interface Article {
  id: string;
  title: string;
  source: string;
  category: 'Văn học' | 'Công nghệ' | 'Kỹ năng' | 'Tin tức' | 'Tài liệu';
  content: string;
  createdAt: number;
  updatedAt: number;
  currentSentenceIndex: number;
  isFavorite: boolean;
  isCompleted: boolean;
}

export interface ReaderPreferences {
  voiceId: VoiceId;
  engine: TTSEngine;
  offlineModelId: OfflinePiperModelId;
  rate: number;
  pitch: number;
  volume: number;
  theme: ReaderTheme;
  font: ReaderFont;
  fontSize: number;
  lineHeight: number;
  autoScroll: boolean;
  filters: SpeechFilters;
}

export interface SentenceItem {
  id: string;
  index: number;
  paragraphIndex: number;
  text: string;
}
