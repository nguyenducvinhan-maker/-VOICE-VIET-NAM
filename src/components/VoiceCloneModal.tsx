import { useEffect, useRef, useState } from 'react';
import { Download, Mic, Sparkles, Square, Upload, X } from 'lucide-react';
import type { ClonedVoiceProfile, OfflinePiperModelId } from '../types/reader';
import {
  analyzeAndEncodeMp3Sample,
  OFFLINE_PIPER_MODELS,
} from '../utils/offlineVoiceEngine';
import type { AnalyzedVoiceSignature } from '../utils/voiceCloneDsp';

interface VoiceCloneModalProps {
  isOpen: boolean;
  defaultModelId: OfflinePiperModelId;
  onClose: () => void;
  onSaveClonedVoice: (voice: ClonedVoiceProfile) => void;
}

export function VoiceCloneModal({
  isOpen,
  defaultModelId,
  onClose,
  onSaveClonedVoice,
}: VoiceCloneModalProps) {
  const [name, setName] = useState('Giọng của tôi (Offline)');
  const [baseModelId, setBaseModelId] = useState<OfflinePiperModelId>(defaultModelId);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [signature, setSignature] = useState<AnalyzedVoiceSignature | null>(null);
  const [mp3PreviewUrl, setMp3PreviewUrl] = useState<string | null>(null);
  const [mp3SizeKb, setMp3SizeKb] = useState<number>(0);

  const [pitchSemitones, setPitchSemitones] = useState(0);
  const [warmthDb, setWarmthDb] = useState(1.5);
  const [clarityDb, setClarityDb] = useState(1.5);
  const [rateMultiplier, setRateMultiplier] = useState(1.0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const mp3UrlRef = useRef<string | null>(null);

  useEffect(() => {
    setBaseModelId(defaultModelId);
  }, [defaultModelId]);

  useEffect(() => {
    if (!isOpen) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (mp3UrlRef.current) {
        URL.revokeObjectURL(mp3UrlRef.current);
        mp3UrlRef.current = null;
      }
      setMp3PreviewUrl(null);
      setMp3SizeKb(0);
      setIsRecording(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (mp3UrlRef.current) {
        URL.revokeObjectURL(mp3UrlRef.current);
      }
    };
  }, []);

  if (!isOpen) return null;

  const processAudioBlob = async (blob: Blob, label: string) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const { signature: sig, mp3Blob } = await analyzeAndEncodeMp3Sample(blob);
      if (mp3UrlRef.current) {
        URL.revokeObjectURL(mp3UrlRef.current);
      }
      const nextUrl = URL.createObjectURL(mp3Blob);
      mp3UrlRef.current = nextUrl;
      setMp3PreviewUrl(nextUrl);
      setMp3SizeKb(Math.max(1, Math.round(mp3Blob.size / 1024)));
      setSignature(sig);
      setSourceLabel(label);
      setPitchSemitones(sig.pitchSemitones);
      setWarmthDb(sig.warmthDb);
      setClarityDb(sig.clarityDb);
      setRateMultiplier(sig.rateMultiplier);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể giải mã tệp âm thanh mẫu. Hãy thử tệp WAV/MP3/M4A hoặc ghi âm trực tiếp.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Trình duyệt không hỗ trợ ghi âm trực tiếp. Vui lòng chọn tệp âm thanh có sẵn.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (timerRef.current) window.clearInterval(timerRef.current);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 200) {
          processAudioBlob(blob, `Ghi âm micro (${Math.max(1, recordSeconds)}s)`);
        }
      };

      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start();
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Không có quyền truy cập Micro. Hãy cấp quyền hoặc tải lên tệp âm thanh mẫu.');
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    processAudioBlob(file, file.name.slice(0, 28));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim() || 'Giọng Clone Offline';
    const created: ClonedVoiceProfile = {
      id: `clone-${Date.now()}`,
      name: cleanName,
      baseModelId,
      pitchSemitones,
      warmthDb,
      clarityDb,
      rateMultiplier,
      measuredF0Hz: signature?.measuredF0Hz ?? Math.round(185 * Math.pow(2, pitchSemitones / 12)),
      sourceLabel: sourceLabel || 'Tùy chỉnh thủ công Offline',
      createdAt: Date.now(),
    };
    onSaveClonedVoice(created);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clone-voice-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 id="clone-voice-title" className="text-base font-bold text-slate-900 dark:text-white">
              Nhân bản giọng nói Offline (Không cần WiFi)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ nhân bản giọng"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Ghi âm 5–15 giây (tự động nén sang .MP3) hoặc chọn một tệp giọng nói mẫu. Hệ thống phân tích cao độ (F0), độ ấm thanh quản và sắc thái ngay trên thiết bị để tạo giọng đọc Offline hoàn toàn không cần kết nối mạng.
          </p>

          {/* Sample capture controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isRecording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span className="tabular-nums">Dừng ghi âm .MP3 ({recordSeconds}s)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={isAnalyzing}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-teal-700 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/70 text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Ghi âm .MP3 (Micro)</span>
              </button>
            )}

            <label className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Tải tệp mẫu (.WAV / .MP3)</span>
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => handleFilePick(e.target.files?.[0])}
              />
            </label>
          </div>

          {error && (
            <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {signature && (
            <div className="p-3.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-xs space-y-2">
              <div className="font-semibold text-teal-900 dark:text-teal-200">
                Đã trích xuất đặc trưng giọng nói ({sourceLabel})
              </div>
              <div className="text-teal-800 dark:text-teal-300 tabular-nums">
                Cao độ đo được: {signature.measuredF0Hz} Hz · Dịch cao độ: {signature.pitchSemitones > 0 ? `+${signature.pitchSemitones}` : signature.pitchSemitones} nửa cung · Thời lượng: {signature.durationSeconds}s
              </div>
              {mp3PreviewUrl && (
                <div className="pt-1.5 flex flex-col sm:flex-row sm:items-center gap-2">
                  <audio
                    controls
                    src={mp3PreviewUrl}
                    className="h-8 flex-1 min-w-0"
                    aria-label="Nghe lại bản ghi âm MP3"
                  />
                  <a
                    href={mp3PreviewUrl}
                    download={`${(name.trim() || 'voice-sample').toLowerCase().replace(/[^a-z0-9\u00C0-\u1EF9]+/gi, '-')}.mp3`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-700/40 bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 hover:bg-teal-50 font-semibold whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="tabular-nums">Tải bản ghi .MP3 ({mp3SizeKb} KB)</span>
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="clone-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tên giọng Clone
              </label>
              <input
                id="clone-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="clone-base-model" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mô hình nền Offline (VN &amp; EN)
              </label>
              <select
                id="clone-base-model"
                value={baseModelId}
                onChange={(e) => setBaseModelId(e.target.value as OfflinePiperModelId)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              >
                <optgroup label="Tiếng Việt Neural">
                  {OFFLINE_PIPER_MODELS.filter((m) => m.id.startsWith('vi_')).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Tiếng Anh Neural">
                  {OFFLINE_PIPER_MODELS.filter((m) => m.id.startsWith('en_')).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          {/* Fine acoustic tuning */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="clone-pitch" className="text-slate-600 dark:text-slate-400">
                  Cao độ giọng (nửa cung)
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
                </span>
              </div>
              <input
                id="clone-pitch"
                type="range"
                min={-6.5}
                max={5.5}
                step={0.25}
                value={pitchSemitones}
                onChange={(e) => setPitchSemitones(Number(e.target.value))}
                className="w-full accent-teal-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="clone-warmth" className="text-slate-600 dark:text-slate-400">
                    Độ trầm ấm
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {warmthDb > 0 ? `+${warmthDb}` : warmthDb} dB
                  </span>
                </div>
                <input
                  id="clone-warmth"
                  type="range"
                  min={-4}
                  max={6}
                  step={0.5}
                  value={warmthDb}
                  onChange={(e) => setWarmthDb(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="clone-clarity" className="text-slate-600 dark:text-slate-400">
                    Độ trong sáng
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {clarityDb > 0 ? `+${clarityDb}` : clarityDb} dB
                  </span>
                </div>
                <input
                  id="clone-clarity"
                  type="range"
                  min={-4}
                  max={6}
                  step={0.5}
                  value={clarityDb}
                  onChange={(e) => setClarityDb(Number(e.target.value))}
                  className="w-full accent-teal-700"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isAnalyzing || isRecording}
              className="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              {isAnalyzing ? 'Đang phân tích...' : 'Lưu giọng Clone Offline'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
