import type { Article, PronunciationRule, SentenceItem, SpeechFilters } from '../types/reader';

const ABBREVIATION_PLACEHOLDERS: Array<[RegExp, string]> = [
  [/\bTP\.HCM\b/g, 'TP_DOT_HCM'],
  [/\bTP\./g, 'TP_DOT_'],
  [/\bPGS\.TS\./g, 'PGS_DOT_TS_DOT_'],
  [/\bThS\./g, 'ThS_DOT_'],
  [/\bTS\./g, 'TS_DOT_'],
  [/\bGS\./g, 'GS_DOT_'],
  [/\bBS\./g, 'BS_DOT_'],
  [/\bKS\./g, 'KS_DOT_'],
  [/\bv\.v\./gi, 'v_DOT_v_DOT_'],
  [/\bSTT\./g, 'STT_DOT_'],
];

function protectAbbreviations(input: string): string {
  let out = input;
  for (const [pattern, token] of ABBREVIATION_PLACEHOLDERS) {
    out = out.replace(pattern, token);
  }
  // Protect decimal numbers like 3.14 or 12.500 and numbered headings like "1. Mở đầu"
  out = out.replace(/(\d)\.(\d)/g, '$1_NUMDOT_$2');
  out = out.replace(/(^|\n)(\s*\d+)\.\s+/g, '$1$2_LISTDOT_ ');
  return out;
}

function restoreAbbreviations(input: string): string {
  return input
    .replaceAll('TP_DOT_HCM', 'TP.HCM')
    .replaceAll('TP_DOT_', 'TP.')
    .replaceAll('PGS_DOT_TS_DOT_', 'PGS.TS.')
    .replaceAll('ThS_DOT_', 'ThS.')
    .replaceAll('TS_DOT_', 'TS.')
    .replaceAll('GS_DOT_', 'GS.')
    .replaceAll('BS_DOT_', 'BS.')
    .replaceAll('KS_DOT_', 'KS.')
    .replaceAll('v_DOT_v_DOT_', 'v.v.')
    .replaceAll('STT_DOT_', 'STT.')
    .replaceAll('_NUMDOT_', '.')
    .replaceAll('_LISTDOT_', '.');
}

export function splitIntoSentences(text: string): SentenceItem[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const items: SentenceItem[] = [];
  let globalIndex = 0;

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const protectedText = protectAbbreviations(paragraph);
    // Split after sentence-ending punctuation followed by whitespace (and optional closing quote/bracket)
    const rawParts = protectedText
      .split(/(?<=[.!?…]+["”’)\]]?)\s+/)
      .map((part) => restoreAbbreviations(part).trim())
      .filter(Boolean);

    for (const part of rawParts) {
      items.push({
        id: `s-${paragraphIndex}-${globalIndex}`,
        index: globalIndex,
        paragraphIndex,
        text: part,
      });
      globalIndex += 1;
    }
  });

  return items;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciationRules(
  text: string,
  rules: PronunciationRule[],
  filters: SpeechFilters
): string {
  let processed = text;

  if (filters.skipUrls) {
    processed = processed.replace(/https?:\/\/[^\s)]+/gi, ' ');
  }

  if (filters.skipCitations) {
    processed = processed.replace(/\[\d+(?:[-,–]\d+)*\]/g, '');
  }

  if (filters.skipParentheses) {
    processed = processed.replace(/\([^()]*\)/g, ' ');
  }

  for (const rule of rules) {
    if (!rule.enabled || !rule.pattern.trim()) continue;
    try {
      const flags = rule.caseSensitive ? 'g' : 'gi';
      if (rule.isRegex) {
        const regex = new RegExp(rule.pattern, flags);
        processed = processed.replace(regex, rule.replacement);
      } else {
        const escaped = escapeRegExp(rule.pattern.trim());
        // Use unicode-safe boundary check when pattern starts/ends with alphanumeric characters
        const startsWord = /^[\p{L}\p{N}]/u.test(rule.pattern.trim());
        const endsWord = /[\p{L}\p{N}]$/u.test(rule.pattern.trim());
        const prefix = startsWord ? '(?<![\\p{L}\\p{N}])' : '';
        const suffix = endsWord ? '(?![\\p{L}\\p{N}])' : '';
        const regex = new RegExp(`${prefix}${escaped}${suffix}`, `${flags}u`);
        processed = processed.replace(regex, rule.replacement);
      }
    } catch {
      // Ignore malformed user regex gracefully
    }
  }

  return processed.replace(/\s{2,}/g, ' ').trim();
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function estimateReadingSeconds(wordCount: number, rate: number = 1): number {
  // Average comfortable Vietnamese TTS speaking pace is ~165 words/minute at 1.0x
  const safeRate = Math.max(0.5, Math.min(3, rate || 1));
  const wordsPerSecond = (165 / 60) * safeRate;
  return Math.max(0, Math.round(wordCount / wordsPerSecond));
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function normalizeEditedText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim();
}

export function cleanExtraBlankLines(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface EditAnchor {
  hadSelection: boolean;
  anchorOffset: number;
  anchorSentenceIndex: number;
  anchorSentenceText: string;
}

export function applyArticleEdits(
  article: Article,
  draftTitle: string,
  draftContent: string,
  overrideSentenceIndex?: number
): Article | null {
  const nextContent = normalizeEditedText(draftContent);
  if (!nextContent) return null;

  const nextTitle = draftTitle.trim() || article.title;
  const nextSentences = splitIntoSentences(nextContent);
  if (nextSentences.length === 0) return null;

  const targetIndex =
    typeof overrideSentenceIndex === 'number'
      ? overrideSentenceIndex
      : article.currentSentenceIndex;
  const clampedIndex = Math.min(Math.max(0, targetIndex), nextSentences.length - 1);
  const contentChanged = nextContent !== article.content;

  return {
    ...article,
    title: nextTitle,
    content: nextContent,
    updatedAt: Date.now(),
    currentSentenceIndex: clampedIndex,
    isCompleted: contentChanged ? false : article.isCompleted,
  };
}

export function findSentenceOffsetInContent(
  content: string,
  sentences: SentenceItem[],
  targetIndex: number
): { start: number; end: number } | null {
  if (!content || sentences.length === 0) return null;
  const clampedTarget = Math.max(0, Math.min(targetIndex, sentences.length - 1));
  let searchFrom = 0;

  for (let i = 0; i <= clampedTarget; i += 1) {
    const sentenceText = sentences[i]?.text;
    if (!sentenceText) continue;
    let idx = content.indexOf(sentenceText, searchFrom);
    if (idx === -1) {
      const prefix = sentenceText.slice(0, Math.min(24, sentenceText.length)).trim();
      if (prefix) {
        idx = content.indexOf(prefix, searchFrom);
      }
    }
    if (idx !== -1) {
      if (i === clampedTarget) {
        return { start: idx, end: Math.min(content.length, idx + sentenceText.length) };
      }
      searchFrom = idx + sentenceText.length;
    }
  }
  return null;
}

export function findSentenceIndexAtCharOffset(
  content: string,
  sentences: SentenceItem[],
  charOffset: number
): number {
  if (!content || sentences.length === 0) return 0;
  const clampedOffset = Math.max(0, Math.min(charOffset, content.length));
  let searchFrom = 0;

  for (let i = 0; i < sentences.length; i += 1) {
    const sentenceText = sentences[i]?.text ?? '';
    if (!sentenceText) continue;
    let idx = content.indexOf(sentenceText, searchFrom);
    if (idx === -1) {
      const prefix = sentenceText.slice(0, Math.min(24, sentenceText.length)).trim();
      if (prefix) {
        idx = content.indexOf(prefix, searchFrom);
      }
    }
    if (idx !== -1) {
      const end = Math.min(content.length, idx + sentenceText.length);
      if (end >= clampedOffset) {
        return i;
      }
      searchFrom = end;
    }
  }

  return Math.max(0, sentences.length - 1);
}

export function remapOffsetAfterCleanBlankLines(before: string, offset: number): number {
  const safeOffset = Math.max(0, Math.min(offset, before.length));
  const prefixBefore = before.slice(0, safeOffset).replace(/\r\n?/g, '\n');
  const cleanedPrefix = prefixBefore
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '');
  return cleanedPrefix.length;
}

export function resolveResumeSentenceIndexAfterEdit({
  originalContent,
  nextContent,
  nextSentences,
  editAnchor,
  editorCursorOffset,
  fallbackSentenceIndex,
}: {
  originalContent: string;
  nextContent: string;
  nextSentences: SentenceItem[];
  editAnchor: EditAnchor | null;
  editorCursorOffset?: number | null;
  fallbackSentenceIndex: number;
}): number {
  if (nextSentences.length === 0) return 0;

  const normalizedOrig = normalizeEditedText(originalContent);
  const normalizedNext = normalizeEditedText(nextContent);

  if (
    typeof editorCursorOffset === 'number' &&
    Number.isFinite(editorCursorOffset) &&
    editorCursorOffset >= 0
  ) {
    return findSentenceIndexAtCharOffset(
      normalizedNext,
      nextSentences,
      editorCursorOffset
    );
  }

  if (!editAnchor) {
    return Math.min(Math.max(0, fallbackSentenceIndex), nextSentences.length - 1);
  }

  if (normalizedOrig === normalizedNext) {
    if (editAnchor.hadSelection) {
      return findSentenceIndexAtCharOffset(
        normalizedNext,
        nextSentences,
        editAnchor.anchorOffset
      );
    }
    return Math.min(Math.max(0, editAnchor.anchorSentenceIndex), nextSentences.length - 1);
  }

  let commonPrefix = 0;
  const maxPrefix = Math.min(normalizedOrig.length, normalizedNext.length);
  while (
    commonPrefix < maxPrefix &&
    normalizedOrig[commonPrefix] === normalizedNext[commonPrefix]
  ) {
    commonPrefix += 1;
  }

  // If text before the edit anchor is unchanged, resume right at the anchor offset
  // (start of the selected passage or start of the paused sentence).
  if (commonPrefix >= editAnchor.anchorOffset) {
    return findSentenceIndexAtCharOffset(
      normalizedNext,
      nextSentences,
      editAnchor.anchorOffset
    );
  }

  // Text earlier than the anchor changed (e.g. earlier lines deleted or compacted).
  // If the anchor sentence text still exists near the length-shifted offset, follow it.
  if (editAnchor.anchorSentenceText) {
    const lengthDelta = normalizedNext.length - normalizedOrig.length;
    const expectedOffset = Math.max(0, editAnchor.anchorOffset + lengthDelta);
    let bestIndex = -1;
    let bestDistance = Infinity;
    let searchFrom = 0;

    for (let i = 0; i < nextSentences.length; i += 1) {
      const sText = nextSentences[i].text;
      const idx = normalizedNext.indexOf(sText, searchFrom);
      if (idx !== -1) {
        searchFrom = idx + sText.length;
        if (sText === editAnchor.anchorSentenceText) {
          const dist = Math.abs(idx - expectedOffset);
          if (dist < bestDistance) {
            bestDistance = dist;
            bestIndex = i;
          }
        }
      }
    }

    if (bestIndex !== -1) {
      return bestIndex;
    }
  }

  // Otherwise, the edit occurred across or right at commonPrefix — resume at the start of the edited region.
  return findSentenceIndexAtCharOffset(normalizedNext, nextSentences, commonPrefix);
}
