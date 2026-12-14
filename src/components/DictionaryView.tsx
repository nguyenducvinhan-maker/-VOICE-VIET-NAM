import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import type { PronunciationRule, SpeechFilters } from '../types/reader';
import { applyPronunciationRules } from '../utils/textProcessor';

interface DictionaryViewProps {
  rules: PronunciationRule[];
  filters: SpeechFilters;
  prefillPattern: string;
  onAddRule: (rule: Omit<PronunciationRule, 'id'>) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onUpdateFilters: (patch: Partial<SpeechFilters>) => void;
  onSpeakSample: (text: string) => void;
}

export function DictionaryView({
  rules,
  filters,
  prefillPattern,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  onUpdateFilters,
  onSpeakSample,
}: DictionaryViewProps) {
  const [pattern, setPattern] = useState(prefillPattern);
  const [replacement, setReplacement] = useState('');
  const [note, setNote] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [testInput, setTestInput] = useState(
    'Theo TS. Minh tại TP.HCM [1], công nghệ AI tăng trưởng 150 km/h với chi phí 500.000 VNĐ.'
  );

  useEffect(() => {
    if (prefillPattern) {
      setPattern(prefillPattern);
    }
  }, [prefillPattern]);

  const transformedOutput = useMemo(
    () => applyPronunciationRules(testInput, rules, filters),
    [testInput, rules, filters]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    onAddRule({
      pattern: pattern.trim(),
      replacement: replacement.trim(),
      isRegex,
      caseSensitive,
      enabled: true,
      note: note.trim() || undefined,
    });
    setPattern('');
    setReplacement('');
    setNote('');
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-28 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
          Từ điển sửa phát âm & Bộ lọc đọc
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Chuyển đổi từ viết tắt, thuật ngữ tiếng Anh hoặc ký hiệu thành cách đọc tiếng Việt tự nhiên trước khi phát âm, tương tự tính năng Edit Speech trên @Voice.
        </p>
      </div>

      {/* Global Speech Filters */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Quy tắc lọc văn bản tự động
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.skipUrls}
              onChange={(e) => onUpdateFilters({ skipUrls: e.target.checked })}
              className="mt-1 accent-teal-700"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Bỏ qua đường dẫn URL
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Không đọc dài dòng các link https://...
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.skipCitations}
              onChange={(e) => onUpdateFilters({ skipCitations: e.target.checked })}
              className="mt-1 accent-teal-700"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Bỏ qua số trích dẫn [1]
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Lọc các chú thích kiểu [1], [2-4] trong tài liệu.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.skipParentheses}
              onChange={(e) => onUpdateFilters({ skipParentheses: e.target.checked })}
              className="mt-1 accent-teal-700"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Bỏ qua chữ trong ngoặc (...)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Giúp mạch đọc sách liền mạch hơn.
              </div>
            </div>
          </label>
        </div>
      </section>

      {/* Add Pronunciation Rule Form */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Thêm quy tắc thay thế phát âm mới
        </h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="rule-pattern"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Từ hoặc mẫu gốc
              </label>
              <input
                id="rule-pattern"
                type="text"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="Ví dụ: CEO hoặc TP.HCM"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="rule-replacement"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Đọc thành tiếng Việt
              </label>
              <input
                id="rule-replacement"
                type="text"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="Ví dụ: Xi I Ô hoặc Thành phố Hồ Chí Minh"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="rule-note"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Ghi chú (tùy chọn)
              </label>
              <input
                id="rule-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Thuật ngữ kinh doanh"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-5 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRegex}
                  onChange={(e) => setIsRegex(e.target.checked)}
                  className="accent-teal-700"
                />
                <span>Dùng biểu thức Regex</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                  className="accent-teal-700"
                />
                <span>Phân biệt chữ HOA / thường</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={!pattern.trim()}
              className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Thêm quy tắc</span>
            </button>
          </div>
        </form>
      </section>

      {/* Rules List */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Danh sách quy tắc ({rules.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => onToggleRule(rule.id)}
                  aria-label={`Bật quy tắc ${rule.pattern}`}
                  className="mt-1 accent-teal-700"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {rule.pattern}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      →
                    </span>
                    <span className="font-medium text-teal-800 dark:text-teal-300">
                      {rule.replacement || '(Bỏ qua)'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {rule.isRegex ? 'Regex' : 'Từ chính xác'}
                    {' · '}
                    {rule.caseSensitive ? 'Phân biệt hoa/thường' : 'Không phân biệt hoa/thường'}
                    {rule.note ? ` · ${rule.note}` : ''}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDeleteRule(rule.id)}
                aria-label={`Xóa quy tắc ${rule.pattern}`}
                className="min-w-[36px] min-h-[36px] self-end sm:self-center flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Live Preview Tester */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Kiểm tra kết quả chuyển đổi trực tiếp
          </h2>
          <button
            type="button"
            onClick={() => onSpeakSample(transformedOutput)}
            className="px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Nghe thử câu này</span>
          </button>
        </div>
        <textarea
          rows={2}
          value={testInput}
          onChange={(e) => setTestInput(e.target.value)}
          aria-label="Văn bản thử nghiệm quy tắc phát âm"
          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
        />
        <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 text-sm text-teal-950 dark:text-teal-100">
          <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 block mb-1">
            Văn bản máy sẽ phát âm:
          </span>
          {transformedOutput}
        </div>
      </section>
    </main>
  );
}
