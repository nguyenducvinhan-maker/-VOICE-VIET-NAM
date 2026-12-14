import * as ort from 'onnxruntime-web';
import { createPiperPhonemize } from '@piper-phonemize';
import type { OfflinePiperModelId } from '../types/reader';
import { encodeFloat32ToMp3 } from './mp3Encoder';
import {
  analyzeVoiceSamplePcm,
  applyVoiceCloneDsp,
  encodeWavPcm16,
  type AnalyzedVoiceSignature,
  type VoiceCloneParameters,
} from './voiceCloneDsp';

export interface OfflineModelOption {
  id: OfflinePiperModelId;
  label: string;
  genderLabel: 'Nam' | 'Nữ';
  sizeLabel: string;
  description: string;
  onnxUrl: string;
  jsonUrl: string;
}

const ONNX_WASM_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
const PIPER_WASM_BASE =
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';

export const OFFLINE_PIPER_MODELS: OfflineModelOption[] = [
  {
    id: 'vi_VN-vais1000-medium',
    label: 'VAIS1000 · Nữ chuẩn (63 MB)',
    genderLabel: 'Nữ',
    sizeLabel: '63 MB',
    description: 'Giọng nữ rõ nét 22 kHz, chuẩn 6 thanh điệu tiếng Việt (mặc định).',
    onnxUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx',
    jsonUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx.json',
  },
  {
    id: 'vi_VN-namminh-medium',
    label: 'Nam Minh · Nam chuẩn Neural (61 MB)',
    genderLabel: 'Nam',
    sizeLabel: '61 MB',
    description: 'Mô hình giọng Nam tiếng Việt Neural tự nhiên, đọc tin tức và thuyết trình.',
    onnxUrl: 'https://huggingface.co/congchualong/piper-voices/resolve/main/namminh.onnx',
    jsonUrl: 'https://huggingface.co/congchualong/piper-voices/resolve/main/namminh.onnx.json',
  },
  {
    id: 'vi_VN-minhquang-medium',
    label: 'Minh Quang · Nam trầm Neural (61 MB)',
    genderLabel: 'Nam',
    sizeLabel: '61 MB',
    description: 'Mô hình giọng Nam trầm ấm, mạnh mẽ, thích hợp đọc truyện dài và sách nói.',
    onnxUrl: 'https://huggingface.co/giahanudyduc/lvc-piper-25/resolve/main/vi-Minh%20Quang.onnx',
    jsonUrl:
      'https://huggingface.co/giahanudyduc/lvc-piper-25/resolve/main/vi-Minh%20Quang.onnx.json',
  },
  {
    id: 'vi_VN-hoaimy-medium',
    label: 'Hoài My · Nữ dịu dàng Neural (61 MB)',
    genderLabel: 'Nữ',
    sizeLabel: '61 MB',
    description: 'Mô hình giọng Nữ miền Nam nhẹ nhàng, êm ái khi nghe ban đêm.',
    onnxUrl: 'https://huggingface.co/congchualong/piper-voices/resolve/main/hoaimy.onnx',
    jsonUrl: 'https://huggingface.co/congchualong/piper-voices/resolve/main/hoaimy.onnx.json',
  },
  {
    id: 'en_US-amy-medium',
    label: 'Emily · Nữ Anh Mỹ Neural (63 MB)',
    genderLabel: 'Nữ',
    sizeLabel: '63 MB',
    description: 'Mô hình giọng Nữ chuẩn Anh-Mỹ (en-US) đọc tiếng Anh ngoại tuyến, hỗ trợ giọng trẻ em.',
    onnxUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/amy/medium/en_US-amy-medium.onnx',
    jsonUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/amy/medium/en_US-amy-medium.onnx.json',
  },
  {
    id: 'en_US-ryan-medium',
    label: 'Ryan · Nam Anh Mỹ Neural (63 MB)',
    genderLabel: 'Nam',
    sizeLabel: '63 MB',
    description: 'Mô hình giọng Nam chuẩn Anh-Mỹ (en-US) đọc tiếng Anh ngoại tuyến.',
    onnxUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/ryan/medium/en_US-ryan-medium.onnx',
    jsonUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/ryan/medium/en_US-ryan-medium.onnx.json',
  },
  {
    id: 'en_GB-alba-medium',
    label: 'Charlotte · Nữ Anh Anh Neural (63 MB)',
    genderLabel: 'Nữ',
    sizeLabel: '63 MB',
    description: 'Mô hình giọng Nữ chuẩn Anh-Anh (en-GB) đọc tiếng Anh quốc ngoại tuyến.',
    onnxUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx',
    jsonUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json',
  },
  {
    id: 'en_GB-alan-medium',
    label: 'Oliver · Nam Anh Anh Neural (63 MB)',
    genderLabel: 'Nam',
    sizeLabel: '63 MB',
    description: 'Mô hình giọng Nam chuẩn Anh-Anh (en-GB) đọc tiếng Anh quốc ngoại tuyến.',
    onnxUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx',
    jsonUrl:
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx.json',
  },
];

export type ValidOfflineModelId =
  | 'vi_VN-vais1000-medium'
  | 'vi_VN-namminh-medium'
  | 'vi_VN-minhquang-medium'
  | 'vi_VN-hoaimy-medium'
  | 'en_US-amy-medium'
  | 'en_US-ryan-medium'
  | 'en_GB-alba-medium'
  | 'en_GB-alan-medium';

export function normalizeOfflineModelId(
  modelId: OfflinePiperModelId | string | undefined
): ValidOfflineModelId {
  if (
    modelId === 'vi_VN-namminh-medium' ||
    modelId === 'vi_VN-minhquang-medium' ||
    modelId === 'vi_VN-hoaimy-medium' ||
    modelId === 'vi_VN-vais1000-medium' ||
    modelId === 'en_US-amy-medium' ||
    modelId === 'en_US-ryan-medium' ||
    modelId === 'en_GB-alba-medium' ||
    modelId === 'en_GB-alan-medium'
  ) {
    return modelId;
  }
  return 'vi_VN-vais1000-medium';
}

export function getOfflineModelSpec(modelId: OfflinePiperModelId | string | undefined): OfflineModelOption {
  const safeId = normalizeOfflineModelId(modelId);
  return OFFLINE_PIPER_MODELS.find((m) => m.id === safeId) ?? OFFLINE_PIPER_MODELS[0];
}

export interface OfflineDownloadProgress {
  percent: number;
  stage: 'downloading' | 'warming' | 'ready';
}

interface PiperConfigJson {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  num_symbols?: number;
  speaker_id_map?: Record<string, number>;
}

const sessionCache = new Map<
  ValidOfflineModelId,
  { session: ort.InferenceSession; config: PiperConfigJson }
>();

let inferenceQueue: Promise<unknown> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = inferenceQueue.then(fn, fn);
  inferenceQueue = next.catch(() => {});
  return next;
}

async function getPiperDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('piper', { create });
  } catch {
    return null;
  }
}

async function readOpfsBlob(filename: string): Promise<Blob | null> {
  const dir = await getPiperDir(false);
  if (!dir) return null;
  try {
    const fh = await dir.getFileHandle(filename);
    const file = await fh.getFile();
    return file.size > 0 ? file : null;
  } catch {
    return null;
  }
}

async function writeOpfsBlob(filename: string, blob: Blob): Promise<void> {
  const dir = await getPiperDir(true);
  if (!dir) return;
  const fh = await dir.getFileHandle(filename, { create: true });
  const writable = await fh.createWritable();
  await writable.write(blob);
  await writable.close();
}

async function removeOpfsFile(filename: string): Promise<void> {
  const dir = await getPiperDir(false);
  if (!dir) return;
  try {
    await dir.removeEntry(filename);
  } catch {
    // Ignore missing entry
  }
}

async function fetchWithProgress(
  url: string,
  onChunk?: (loaded: number, total: number) => void
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không tải được tệp mô hình (${res.status}).`);
  }
  const total = Number(res.headers.get('content-length') || 0);
  const reader = res.body?.getReader();
  if (!reader) {
    return await res.blob();
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      onChunk?.(loaded, total);
    }
  }
  const blobParts = chunks.map((c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength));
  return new Blob(blobParts as BlobPart[], {
    type: res.headers.get('content-type') || 'application/octet-stream',
  });
}

async function ensureModelFilesInOpfs(
  modelId: ValidOfflineModelId,
  onProgress?: (p: OfflineDownloadProgress) => void
): Promise<{ onnxBlob: Blob; config: PiperConfigJson }> {
  const spec = getOfflineModelSpec(modelId);
  const onnxFile = `${spec.id}.onnx`;
  const jsonFile = `${spec.id}.onnx.json`;

  let jsonBlob = await readOpfsBlob(jsonFile);
  let onnxBlob = await readOpfsBlob(onnxFile);

  if (!jsonBlob) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        `Bạn đang ngoại tuyến và chưa tải mô hình "${spec.label}". Hãy kết nối mạng một lần để tải về máy.`
      );
    }
    jsonBlob = await fetchWithProgress(spec.jsonUrl);
    await writeOpfsBlob(jsonFile, jsonBlob);
  }

  if (!onnxBlob) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        `Bạn đang ngoại tuyến và chưa tải mô hình "${spec.label}". Hãy kết nối mạng một lần để tải về máy.`
      );
    }
    onProgress?.({ percent: 4, stage: 'downloading' });
    onnxBlob = await fetchWithProgress(spec.onnxUrl, (loaded, total) => {
      if (total > 0) {
        const pct = Math.min(90, Math.max(5, Math.round((loaded / total) * 90)));
        onProgress?.({ percent: pct, stage: 'downloading' });
      }
    });
    await writeOpfsBlob(onnxFile, onnxBlob);
  }

  const config = JSON.parse(await jsonBlob.text()) as PiperConfigJson;
  return { onnxBlob, config };
}

async function getOrCreateSession(
  modelId: ValidOfflineModelId,
  onProgress?: (p: OfflineDownloadProgress) => void
): Promise<{ session: ort.InferenceSession; config: PiperConfigJson }> {
  const cached = sessionCache.get(modelId);
  if (cached) return cached;

  const { onnxBlob, config } = await ensureModelFilesInOpfs(modelId, onProgress);

  onProgress?.({ percent: 94, stage: 'warming' });
  ort.env.wasm.wasmPaths = ONNX_WASM_CDN;
  ort.env.wasm.numThreads =
    typeof self !== 'undefined' && self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 2)
      : 1;

  const session = await ort.InferenceSession.create(await onnxBlob.arrayBuffer());
  if (sessionCache.size >= 2) {
    const oldestKey = sessionCache.keys().next().value;
    if (oldestKey) sessionCache.delete(oldestKey);
  }
  const entry = { session, config };
  sessionCache.set(modelId, entry);
  return entry;
}

async function phonemizeText(text: string, espeakVoice: string): Promise<number[]> {
  const inputPayload = JSON.stringify([{ text: text.trim() }]);
  return new Promise<number[]>((resolve, reject) => {
    let settled = false;
    createPiperPhonemize({
      print: (line: string) => {
        if (settled) return;
        try {
          const parsed = JSON.parse(line) as { phoneme_ids?: number[] };
          if (Array.isArray(parsed.phoneme_ids)) {
            settled = true;
            resolve(parsed.phoneme_ids);
          }
        } catch {
          // Ignore non-JSON log lines
        }
      },
      printErr: (err: string) => {
        if (!settled) {
          settled = true;
          reject(new Error(err || 'Lỗi bộ tách âm vị tiếng Việt.'));
        }
      },
      locateFile: (file: string) => {
        if (file.endsWith('.wasm')) return `${PIPER_WASM_BASE}.wasm`;
        if (file.endsWith('.data')) return `${PIPER_WASM_BASE}.data`;
        return file;
      },
    })
      .then((mod) => {
        mod.callMain([
          '-l',
          espeakVoice || 'vi',
          '--input',
          inputPayload,
          '--espeak_data',
          '/espeak-ng-data',
        ]);
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error('Không khởi tạo được WASM âm vị.'));
        }
      });
  });
}

async function runModelInference(
  text: string,
  modelId: ValidOfflineModelId,
  onProgress?: (p: OfflineDownloadProgress) => void
): Promise<Uint8Array> {
  return runSerialized(async () => {
    const { session, config } = await getOrCreateSession(modelId, onProgress);
    const rawIds = await phonemizeText(text, config.espeak?.voice || 'vi');
    const maxSymbol = (config.num_symbols ?? 256) - 1;
    const phonemeIds = rawIds.map((id) => (id >= 0 && id <= maxSymbol ? id : 0));

    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor('int64', BigInt64Array.from(phonemeIds.map((n) => BigInt(n))), [
        1,
        phonemeIds.length,
      ]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(phonemeIds.length)])),
      scales: new ort.Tensor('float32', [
        config.inference?.noise_scale ?? 0.667,
        config.inference?.length_scale ?? 1.0,
        config.inference?.noise_w ?? 0.8,
      ]),
    };

    if (config.speaker_id_map && Object.keys(config.speaker_id_map).length > 0) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]));
    }

    const outputs = await session.run(feeds);
    const pcm = outputs.output.data as Float32Array;
    const sampleRate = config.audio?.sample_rate || 22050;
    return encodeWavPcm16(pcm, sampleRate);
  });
}

export async function getStoredOfflineModels(): Promise<OfflinePiperModelId[]> {
  const dir = await getPiperDir(false);
  if (!dir) return [];
  const stored: OfflinePiperModelId[] = [];
  for (const model of OFFLINE_PIPER_MODELS) {
    try {
      const onnx = await dir.getFileHandle(`${model.id}.onnx`);
      const json = await dir.getFileHandle(`${model.id}.onnx.json`);
      const [fOnnx, fJson] = await Promise.all([onnx.getFile(), json.getFile()]);
      if (fOnnx.size > 1024 * 1024 && fJson.size > 100) {
        stored.push(model.id);
      }
    } catch {
      // Not stored
    }
  }
  return stored;
}

export async function isOfflineModelDownloaded(
  modelId: OfflinePiperModelId
): Promise<boolean> {
  const safeId = normalizeOfflineModelId(modelId);
  const stored = await getStoredOfflineModels();
  return stored.includes(safeId);
}

/**
 * Downloads the neural Vietnamese ONNX model into OPFS AND runs a tiny
 * warmup inference so the Service Worker also caches all ONNX/Piper WASM files.
 */
export async function downloadAndWarmOfflineModel(
  modelId: OfflinePiperModelId,
  onProgress?: (p: OfflineDownloadProgress) => void
): Promise<void> {
  const safeModelId = normalizeOfflineModelId(modelId);
  onProgress?.({ percent: 3, stage: 'downloading' });
  const warmupText = safeModelId.startsWith('en_') ? 'Hello.' : 'Xin chào.';
  await runModelInference(warmupText, safeModelId, onProgress);
  onProgress?.({ percent: 100, stage: 'ready' });
}

export async function removeOfflineModel(modelId: OfflinePiperModelId): Promise<void> {
  const safeId = normalizeOfflineModelId(modelId);
  sessionCache.delete(safeId);
  await Promise.all([removeOpfsFile(`${safeId}.onnx`), removeOpfsFile(`${safeId}.onnx.json`)]);
}

export async function synthesizeOfflineClonedWav(
  text: string,
  modelId: OfflinePiperModelId,
  cloneParams: Pick<VoiceCloneParameters, 'pitchSemitones' | 'warmthDb' | 'clarityDb'>,
  onProgress?: (p: OfflineDownloadProgress) => void
): Promise<Uint8Array> {
  const safeModelId = normalizeOfflineModelId(modelId);
  const rawWav = await runModelInference(text.trim(), safeModelId, onProgress);
  return applyVoiceCloneDsp(rawWav, cloneParams);
}

export async function analyzeAudioFileForCloning(
  audioBlob: Blob
): Promise<AnalyzedVoiceSignature> {
  const { signature } = await analyzeAndEncodeMp3Sample(audioBlob);
  return signature;
}

export async function analyzeAndEncodeMp3Sample(
  audioBlob: Blob
): Promise<{ signature: AnalyzedVoiceSignature; mp3Blob: Blob }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Trình duyệt không hỗ trợ phân tích âm thanh Web Audio.');
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const len = decoded.length;
    const channels = decoded.numberOfChannels || 1;
    const mono = new Float32Array(len);

    for (let ch = 0; ch < channels; ch += 1) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < len; i += 1) {
        mono[i] += chData[i] / channels;
      }
    }

    const signature = analyzeVoiceSamplePcm(mono, decoded.sampleRate);
    const mp3Bytes = encodeFloat32ToMp3(mono, decoded.sampleRate, 128);
    const mp3Blob = new Blob([mp3Bytes.slice().buffer], { type: 'audio/mpeg' });
    return { signature, mp3Blob };
  } finally {
    await ctx.close().catch(() => {});
  }
}
