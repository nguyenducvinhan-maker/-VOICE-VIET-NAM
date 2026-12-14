import { Mp3Encoder } from '@breezystack/lamejs';

const MPEG_SUPPORTED_RATES = [
  8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000,
] as const;

export function snapToSupportedMp3Rate(sampleRate: number): number {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 22050;
  let closest: number = MPEG_SUPPORTED_RATES[0];
  let bestDiff = Math.abs(safeRate - closest);
  for (const candidate of MPEG_SUPPORTED_RATES) {
    const diff = Math.abs(safeRate - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = candidate;
    }
  }
  return closest;
}

export function resampleMonoFloat32(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (samples.length === 0 || fromRate <= 0 || toRate <= 0 || fromRate === toRate) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const srcPos = i * ratio;
    const i0 = Math.min(samples.length - 1, Math.floor(srcPos));
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = srcPos - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

function concatUint8Chunks(chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function encodePcm16ToMp3(
  leftSamples: Int16Array,
  sampleRate: number,
  kbps = 128,
  channels = 1,
  rightSamples?: Int16Array
): Uint8Array {
  if (leftSamples.length === 0) {
    throw new Error('Không có dữ liệu âm thanh để mã hóa MP3.');
  }

  const safeChannels = channels >= 2 && rightSamples ? 2 : 1;
  const targetRate = snapToSupportedMp3Rate(sampleRate);

  let left = leftSamples;
  let right = rightSamples;
  if (targetRate !== sampleRate) {
    const floatLeft = new Float32Array(leftSamples.length);
    for (let i = 0; i < leftSamples.length; i += 1) {
      floatLeft[i] = leftSamples[i] / 32768;
    }
    left = float32ToInt16(resampleMonoFloat32(floatLeft, sampleRate, targetRate));

    if (safeChannels === 2 && rightSamples) {
      const floatRight = new Float32Array(rightSamples.length);
      for (let i = 0; i < rightSamples.length; i += 1) {
        floatRight[i] = rightSamples[i] / 32768;
      }
      right = float32ToInt16(resampleMonoFloat32(floatRight, sampleRate, targetRate));
    }
  }

  const encoder = new Mp3Encoder(safeChannels, targetRate, kbps);
  const blockSize = 1152;
  const mp3Chunks: Uint8Array[] = [];

  for (let i = 0; i < left.length; i += blockSize) {
    const leftChunk = left.subarray(i, i + blockSize);
    const encoded =
      safeChannels === 2 && right
        ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
        : encoder.encodeBuffer(leftChunk);
    if (encoded.length > 0) {
      mp3Chunks.push(encoded);
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(flushed);
  }

  return concatUint8Chunks(mp3Chunks);
}

export function encodeFloat32ToMp3(
  samples: Float32Array,
  sampleRate: number,
  kbps = 128
): Uint8Array {
  if (samples.length === 0) {
    throw new Error('Dữ liệu âm thanh ghi âm trống, không thể tạo tệp MP3.');
  }
  const targetRate = snapToSupportedMp3Rate(sampleRate);
  const normalized =
    targetRate !== sampleRate ? resampleMonoFloat32(samples, sampleRate, targetRate) : samples;
  return encodePcm16ToMp3(float32ToInt16(normalized), targetRate, kbps, 1);
}

export function convertWavToMp3(wavBytes: Uint8Array, kbps = 128): Uint8Array {
  if (wavBytes.length < 44) {
    throw new Error('Dữ liệu WAV không hợp lệ để chuyển sang MP3.');
  }
  const riff =
    String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]);
  const wave =
    String.fromCharCode(wavBytes[8], wavBytes[9], wavBytes[10], wavBytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Định dạng âm thanh không phải chuẩn RIFF/WAVE.');
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let channels = view.getUint16(22, true) || 1;
  let sampleRate = view.getUint32(24, true) || 22050;
  let bitsPerSample = view.getUint16(34, true) || 16;

  let dataStart = 44;
  let dataLength = wavBytes.length - 44;
  let offset = 12;

  while (offset + 8 <= wavBytes.length) {
    const chunkId = String.fromCharCode(
      wavBytes[offset],
      wavBytes[offset + 1],
      wavBytes[offset + 2],
      wavBytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ' && offset + 24 <= wavBytes.length) {
      channels = view.getUint16(offset + 10, true) || channels;
      sampleRate = view.getUint32(offset + 12, true) || sampleRate;
      bitsPerSample = view.getUint16(offset + 22, true) || bitsPerSample;
    } else if (chunkId === 'data') {
      dataStart = offset + 8;
      dataLength = Math.min(chunkSize, wavBytes.length - dataStart);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (bitsPerSample !== 16) {
    throw new Error('Chỉ hỗ trợ chuyển đổi WAV PCM 16-bit sang MP3.');
  }

  const bytesPerFrame = 2 * channels;
  const totalFrames = Math.floor(dataLength / bytesPerFrame);
  if (totalFrames <= 0) {
    throw new Error('Tệp âm thanh WAV không chứa dữ liệu mẫu.');
  }

  if (channels >= 2) {
    const left = new Int16Array(totalFrames);
    const right = new Int16Array(totalFrames);
    for (let i = 0; i < totalFrames; i += 1) {
      const base = dataStart + i * bytesPerFrame;
      left[i] = view.getInt16(base, true);
      right[i] = view.getInt16(base + 2, true);
    }
    return encodePcm16ToMp3(left, sampleRate, kbps, 2, right);
  }

  const mono = new Int16Array(totalFrames);
  for (let i = 0; i < totalFrames; i += 1) {
    mono[i] = view.getInt16(dataStart + i * 2, true);
  }
  return encodePcm16ToMp3(mono, sampleRate, kbps, 1);
}
