import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitIntoSentences,
  applyPronunciationRules,
  countWords,
  estimateReadingSeconds,
  formatDuration,
  normalizeEditedText,
  cleanExtraBlankLines,
  applyArticleEdits,
  findSentenceOffsetInContent,
  findSentenceIndexAtCharOffset,
  remapOffsetAfterCleanBlankLines,
  resolveResumeSentenceIndexAfterEdit,
} from './textProcessor';
import type { Article, PronunciationRule, SpeechFilters } from '../types/reader';

const baseFilters: SpeechFilters = {
  skipUrls: true,
  skipCitations: true,
  skipParentheses: false,
  pauseBetweenSentencesMs: 250,
};

test('splitIntoSentences preserves Vietnamese abbreviations and decimal numbers', () => {
  const input =
    'Theo TS. Minh tại TP.HCM, tốc độ đạt 3.14 lần. Đây là bước tiến lớn! Bạn thấy sao?';
  const result = splitIntoSentences(input);
  assert.equal(result.length, 3);
  assert.equal(result[0].text, 'Theo TS. Minh tại TP.HCM, tốc độ đạt 3.14 lần.');
  assert.equal(result[1].text, 'Đây là bước tiến lớn!');
  assert.equal(result[2].text, 'Bạn thấy sao?');
});

test('splitIntoSentences tracks paragraph indices across blank lines', () => {
  const input = 'Đoạn một câu một. Đoạn một câu hai.\n\nĐoạn hai câu một.';
  const result = splitIntoSentences(input);
  assert.equal(result.length, 3);
  assert.equal(result[0].paragraphIndex, 0);
  assert.equal(result[1].paragraphIndex, 0);
  assert.equal(result[2].paragraphIndex, 1);
  assert.equal(result[2].index, 2);
});

test('applyPronunciationRules expands abbreviations and respects filters', () => {
  const rules: PronunciationRule[] = [
    {
      id: '1',
      pattern: 'TP.HCM',
      replacement: 'Thành phố Hồ Chí Minh',
      isRegex: false,
      caseSensitive: false,
      enabled: true,
    },
    {
      id: '2',
      pattern: 'AI',
      replacement: 'Ây Ai',
      isRegex: false,
      caseSensitive: true,
      enabled: true,
    },
  ];

  const text = 'Công nghệ AI ở TP.HCM [1] xem thêm tại https://example.com/ai (bản thử nghiệm).';
  const spoken = applyPronunciationRules(text, rules, baseFilters);
  assert.equal(
    spoken,
    'Công nghệ Ây Ai ở Thành phố Hồ Chí Minh xem thêm tại (bản thử nghiệm).'
  );

  const withoutParens = applyPronunciationRules(text, rules, {
    ...baseFilters,
    skipParentheses: true,
  });
  assert.equal(withoutParens, 'Công nghệ Ây Ai ở Thành phố Hồ Chí Minh xem thêm tại .');
});

test('countWords, estimateReadingSeconds, and formatDuration work accurately', () => {
  assert.equal(countWords('Xin chào Việt Nam'), 4);
  assert.equal(countWords('   '), 0);
  assert.equal(estimateReadingSeconds(165, 1), 60);
  assert.equal(estimateReadingSeconds(165, 2), 30);
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3665), '1:01:05');
});

test('normalizeEditedText and cleanExtraBlankLines preserve user paragraph breaks and tidy excess whitespace', () => {
  assert.equal(
    normalizeEditedText('  Đoạn một.\r\n\r\nĐoạn hai.  \r\n'),
    'Đoạn một.\n\nĐoạn hai.'
  );
  assert.equal(
    cleanExtraBlankLines('Dòng 1   \n\n\n\nDòng 2\t\nDòng 3'),
    'Dòng 1\n\nDòng 2\nDòng 3'
  );
});

test('applyArticleEdits validates non-empty text, preserves title fallback, and clamps sentence index', () => {
  const baseArticle: Article = {
    id: 'art-1',
    title: 'Bài đọc gốc',
    source: 'Thử nghiệm',
    category: 'Tài liệu',
    content: 'Câu 1. Câu 2. Câu 3. Câu 4.',
    createdAt: 1000,
    updatedAt: 1000,
    currentSentenceIndex: 3,
    isFavorite: true,
    isCompleted: true,
  };

  assert.equal(applyArticleEdits(baseArticle, 'Tiêu đề mới', '   \n\n  '), null);

  const edited = applyArticleEdits(baseArticle, '  Tiêu đề đã sửa  ', 'Câu mới 1.\n\nCâu mới 2.');
  assert.ok(edited);
  assert.equal(edited.title, 'Tiêu đề đã sửa');
  assert.equal(edited.content, 'Câu mới 1.\n\nCâu mới 2.');
  assert.equal(edited.currentSentenceIndex, 1);
  assert.equal(edited.isFavorite, true);
  assert.equal(edited.isCompleted, false);

  const overridden = applyArticleEdits(baseArticle, 'Bài đọc gốc', 'A. B. C.', 1);
  assert.ok(overridden);
  assert.equal(overridden.currentSentenceIndex, 1);

  const fallbackTitle = applyArticleEdits(baseArticle, '   ', baseArticle.content);
  assert.ok(fallbackTitle);
  assert.equal(fallbackTitle.title, 'Bài đọc gốc');
  assert.equal(fallbackTitle.isCompleted, true);
});

test('findSentenceOffsetInContent locates sequential occurrences of paused sentences accurately', () => {
  const content = 'Xin chào.\n\nCâu giữa cần sửa.\n\nXin chào.';
  const sentences = splitIntoSentences(content);
  const third = findSentenceOffsetInContent(content, sentences, 2);
  assert.ok(third);
  assert.equal(content.slice(third.start, third.end), 'Xin chào.');
  assert.ok(third.start > content.indexOf('Câu giữa'));
});

test('findSentenceIndexAtCharOffset and remapOffsetAfterCleanBlankLines map offsets accurately', () => {
  const content = 'Câu một.\n\nCâu hai ở giữa.\n\nCâu ba cuối.';
  const sentences = splitIntoSentences(content);
  assert.equal(findSentenceIndexAtCharOffset(content, sentences, 0), 0);
  assert.equal(findSentenceIndexAtCharOffset(content, sentences, 8), 0); // trailing punctuation of Câu một
  assert.equal(findSentenceIndexAtCharOffset(content, sentences, 10), 1);
  assert.equal(findSentenceIndexAtCharOffset(content, sentences, 18), 1);
  assert.equal(findSentenceIndexAtCharOffset(content, sentences, 28), 2);

  const messy = 'Câu một.   \n\n\n\nCâu hai ở giữa.';
  const origOffset = messy.indexOf('Câu hai');
  const cleaned = cleanExtraBlankLines(messy);
  const remapped = remapOffsetAfterCleanBlankLines(messy, origOffset);
  assert.equal(cleaned.slice(remapped, remapped + 7), 'Câu hai');
});

test('resolveResumeSentenceIndexAfterEdit resumes at cursor position before Lưu or edited selection start', () => {
  const orig = 'Câu 1.\n\nCâu 2 cần sửa.\n\nCâu 3.\n\nCâu 4.';
  // Case 1: User selected text inside Câu 2 and edited it (cursor right before Lưu is inside Câu 2)
  const next1 = 'Câu 1.\n\nCâu 2 đã sửa xong. Câu thêm mới.\n\nCâu 3.\n\nCâu 4.';
  const idx1 = resolveResumeSentenceIndexAfterEdit({
    originalContent: orig,
    nextContent: next1,
    nextSentences: splitIntoSentences(next1),
    editAnchor: {
      hadSelection: true,
      anchorOffset: orig.indexOf('cần sửa'),
      anchorSentenceIndex: 1,
      anchorSentenceText: 'Câu 2 cần sửa.',
    },
    editorCursorOffset: next1.indexOf('đã sửa xong') + 'đã sửa xong'.length,
    fallbackSentenceIndex: 0,
  });
  assert.equal(idx1, 1);

  // Case 2: User moved cursor to Câu 4 right before pressing Lưu -> resumes at Câu 4
  const idxCursorMoved = resolveResumeSentenceIndexAfterEdit({
    originalContent: orig,
    nextContent: next1,
    nextSentences: splitIntoSentences(next1),
    editAnchor: {
      hadSelection: true,
      anchorOffset: orig.indexOf('cần sửa'),
      anchorSentenceIndex: 1,
      anchorSentenceText: 'Câu 2 cần sửa.',
    },
    editorCursorOffset: next1.indexOf('Câu 4.') + 3,
    fallbackSentenceIndex: 0,
  });
  assert.equal(idxCursorMoved, 4);

  // Case 3: No selection, paused at Câu 3 (index 2), deleted Câu 2 above it -> follows Câu 3 to index 1
  const next2 = 'Câu 1.\n\nCâu 3.\n\nCâu 4.';
  const idx2 = resolveResumeSentenceIndexAfterEdit({
    originalContent: orig,
    nextContent: next2,
    nextSentences: splitIntoSentences(next2),
    editAnchor: {
      hadSelection: false,
      anchorOffset: orig.indexOf('Câu 3.'),
      anchorSentenceIndex: 2,
      anchorSentenceText: 'Câu 3.',
    },
    fallbackSentenceIndex: 2,
  });
  assert.equal(idx2, 1);

  // Case 4: User highlighted Câu 3 and saved without edits -> resumes at Câu 3 (index 2)
  const idx3 = resolveResumeSentenceIndexAfterEdit({
    originalContent: orig,
    nextContent: orig,
    nextSentences: splitIntoSentences(orig),
    editAnchor: {
      hadSelection: true,
      anchorOffset: orig.indexOf('Câu 3.'),
      anchorSentenceIndex: 2,
      anchorSentenceText: 'Câu 3.',
    },
    fallbackSentenceIndex: 0,
  });
  assert.equal(idx3, 2);
});
