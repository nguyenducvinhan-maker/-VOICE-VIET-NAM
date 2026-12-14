export interface DecodedWav {
  sampleRate: number;
  channels: number;
  samples: Float32Array;
}

export interface VoiceCloneParameters {
  pitchSemitones: number;
  warmthDb: number;
  clarityDb: number;
  rateMultiplier: number;
}

export interface AnalyzedVoiceSignature extends VoiceCloneParameters {
  measuredF0Hz: number;
  durationSeconds: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function decodeWavPcm16(wavBytes: Uint8Array): DecodedWav {
  if (wavBytes.length < 44) {
    throw new Error('Dữ liệu WAV không đủ độ dài.');
  }
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const channels = view.getUint16(22, true) || 1;
  const sampleRate = view.getUint32(24, true) || 22050;

  let offset = 12;
  let dataStart = 44;
  let dataLength = wavBytes.length - 44;
  while (offset + 8 <= wavBytes.length) {
    const id =
      String.fromCharCode(wavBytes[offset]) +
      String.fromCharCode(wavBytes[offset + 1]) +
      String.fromCharCode(wavBytes[offset + 2]) +
      String.fromCharCode(wavBytes[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      dataStart = offset + 8;
      dataLength = Math.min(size, wavBytes.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  const totalFrames = Math.floor(dataLength / (2 * channels));
  const samples = new Float32Array(totalFrames);
  for (let i = 0; i < totalFrames; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      sum += view.getInt16(dataStart + (i * channels + ch) * 2, true) / 32768;
    }
    samples[i] = sum / channels;
  }

  return { sampleRate, channels: 1, samples };
}

export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const byteLength = 44 + samples.length * 2;
  const out = new Uint8Array(byteLength);
  const view = new DataView(out.buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) out[pos + i] = str.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, byteLength - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i += 1) {
    const s = clamp(samples[i], -1, 1);
    view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }
  return out;
}

/**
 * Overlap-add time-scale + linear resample pitch shifter.
 * Preserves duration while shifting fundamental frequency by `semitones`.
 */
export function pitchShiftFloat32(
  input: Float32Array,
  sampleRate: number,
  semitones: number
): Float32Array {
  if (input.length === 0 || Math.abs(semitones) < 0.08) {
    return input;
  }

  const ratio = Math.pow(2, clamp(semitones, -7, 7) / 12);
  // Step 1: Time-stretch by `ratio` using OLA grains so resampling restores original length
  const winSize = Math.max(256, Math.round(sampleRate * 0.036)); // ~36ms frame
  const halfWin = Math.floor(winSize / 2);
  const analysisHop = Math.max(64, Math.floor(halfWin / 2));
  const synthesisHop = Math.max(32, Math.round(analysisHop * ratio));

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i += 1) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  const stretchedLen = Math.max(
    winSize,
    Math.ceil((input.length / analysisHop) * synthesisHop) + winSize
  );
  const stretched = new Float32Array(stretchedLen);
  const norm = new Float32Array(stretchedLen);

  let inPos = 0;
  let outPos = 0;
  while (inPos + winSize <= input.length && outPos + winSize <= stretchedLen) {
    for (let i = 0; i < winSize; i += 1) {
      const w = hann[i];
      stretched[outPos + i] += input[inPos + i] * w;
      norm[outPos + i] += w;
    }
    inPos += analysisHop;
    outPos += synthesisHop;
  }

  for (let i = 0; i < stretchedLen; i += 1) {
    if (norm[i] > 1e-4) stretched[i] /= norm[i];
  }

  // Step 2: Resample back down/up to original length (`input.length`)
  const out = new Float32Array(input.length);
  const activeLength = Math.max(1, outPos + winSize / 2);
  const step = activeLength / input.length;

  for (let i = 0; i < input.length; i += 1) {
    const srcIdx = i * step;
    const idx0 = Math.min(stretched.length - 1, Math.floor(srcIdx));
    const idx1 = Math.min(stretched.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    out[i] = stretched[idx0] * (1 - frac) + stretched[idx1] * frac;
  }

  return out;
}

/**
 * Apply Audio-EQ-Cookbook biquad shelving filter in-place on mono PCM buffer.
 */
function applyShelfFilter(
  samples: Float32Array,
  sampleRate: number,
  type: 'lowshelf' | 'highshelf',
  freqHz: number,
  gainDb: number
): void {
  if (Math.abs(gainDb) < 0.1 || samples.length === 0) return;

  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const sqrtA = Math.sqrt(A);
  const S = 0.85;
  const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);

  let b0: number;
  let b1: number;
  let b2: number;
  let a0: number;
  let a1: number;
  let a2: number;

  if (type === 'lowshelf') {
    b0 = A * (A + 1 - (A - 1) * cosW0 + 2 * sqrtA * alpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - 2 * sqrtA * alpha);
    a0 = A + 1 + (A - 1) * cosW0 + 2 * sqrtA * alpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - 2 * sqrtA * alpha;
  } else {
    b0 = A * (A + 1 + (A - 1) * cosW0 + 2 * sqrtA * alpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - 2 * sqrtA * alpha);
    a0 = A + 1 - (A - 1) * cosW0 + 2 * sqrtA * alpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - 2 * sqrtA * alpha;
  }

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const x0 = samples[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = clamp(y0, -0.98, 0.98);
  }
}

export function applyVoiceCloneDsp(
  wavBytes: Uint8Array,
  params: Pick<VoiceCloneParameters, 'pitchSemitones' | 'warmthDb' | 'clarityDb'>
): Uint8Array {
  const needsPitch = Math.abs(params.pitchSemitones) >= 0.08;
  const needsEq = Math.abs(params.warmthDb) >= 0.1 || Math.abs(params.clarityDb) >= 0.1;
  if (!needsPitch && !needsEq) {
    return wavBytes;
  }

  const decoded = decodeWavPcm16(wavBytes);
  const processed = needsPitch
    ? pitchShiftFloat32(decoded.samples, decoded.sampleRate, params.pitchSemitones)
    : decoded.samples.slice();

  applyShelfFilter(processed, decoded.sampleRate, 'lowshelf', 210, clamp(params.warmthDb, -8, 8));
  applyShelfFilter(processed, decoded.sampleRate, 'highshelf', 2800, clamp(params.clarityDb, -8, 8));

  return encodeWavPcm16(processed, decoded.sampleRate);
}

/**
 * Analyze a user's recorded or uploaded voice PCM sample completely offline
 * to derive fundamental frequency (F0 Hz), chest warmth, brightness, and cadence.
 */
export function analyzeVoiceSamplePcm(
  samples: Float32Array,
  sampleRate: number
): AnalyzedVoiceSignature {
  const durationSeconds = samples.length / Math.max(1, sampleRate);
  const frameSize = Math.max(512, Math.round(sampleRate * 0.04));
  const hop = Math.round(frameSize / 2);
  const minLag = Math.max(10, Math.floor(sampleRate / 340));
  const maxLag = Math.min(frameSize - 2, Math.ceil(sampleRate / 70));

  const f0Values: number[] = [];
  let lowEnergy = 0;
  let highEnergy = 0;
  let activeFrames = 0;

  for (let start = 0; start + frameSize <= samples.length; start += hop) {
    let rms = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const s = samples[start + i];
      rms += s * s;
    }
    rms = Math.sqrt(rms / frameSize);
    if (rms < 0.015) continue;

    activeFrames += 1;
    // Zero-crossing + first-difference proxy for spectral brightness vs warmth
    let diffSq = 0;
    for (let i = 1; i < frameSize; i += 1) {
      const d = samples[start + i] - samples[start + i - 1];
      diffSq += d * d;
    }
    lowEnergy += rms * rms;
    highEnergy += diffSq / frameSize;

    // Normalized autocorrelation with McLeod/YIN first-major-peak rule to prevent octave-halving
    const corrs = new Float32Array(maxLag + 1);
    let globalMax = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let i = 0; i < frameSize - lag; i += 1) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const denom = Math.sqrt(denA * denB);
      const corr = denom > 1e-8 ? num / denom : 0;
      corrs[lag] = corr;
      if (corr > globalMax) globalMax = corr;
    }

    if (globalMax >= 0.4) {
      const threshold = Math.max(0.4, globalMax * 0.92);
      let lag = minLag + 1;
      // Find first local peak above threshold
      while (lag < maxLag) {
        if (corrs[lag] >= threshold && corrs[lag] >= corrs[lag - 1] && corrs[lag] >= corrs[lag + 1]) {
          // Refine peak slightly while climbing
          let peakLag = lag;
          while (peakLag + 1 < maxLag && corrs[peakLag + 1] > corrs[peakLag]) {
            peakLag += 1;
          }
          f0Values.push(sampleRate / peakLag);
          break;
        }
        lag += 1;
      }
    }
  }

  f0Values.sort((a, b) => a - b);
  const medianF0 =
    f0Values.length > 0 ? f0Values[Math.floor(f0Values.length / 2)] : 175;

  // Base Vietnamese Piper model sits around ~185 Hz neutral female/tenor register
  const BASE_MODEL_F0 = 185;
  const rawSemitones = 12 * Math.log2(clamp(medianF0, 75, 320) / BASE_MODEL_F0);
  const pitchSemitones = Number(clamp(rawSemitones, -6.5, 5.5).toFixed(2));

  const brightnessRatio = activeFrames > 0 ? highEnergy / Math.max(1e-6, lowEnergy) : 0.35;
  const clarityDb = Number(clamp((brightnessRatio - 0.32) * 10, -3.5, 5.5).toFixed(1));
  const warmthDb = Number(clamp(3.0 - (brightnessRatio - 0.25) * 6, -2.5, 5.5).toFixed(1));

  // Estimate cadence multiplier gently around 1.0
  const speechDensity = activeFrames / Math.max(1, Math.floor(samples.length / hop));
  const rateMultiplier = Number(clamp(0.92 + speechDensity * 0.16, 0.88, 1.12).toFixed(2));

  return {
    measuredF0Hz: Math.round(medianF0),
    durationSeconds: Number(durationSeconds.toFixed(1)),
    pitchSemitones,
    warmthDb,
    clarityDb,
    rateMultiplier,
  };
}
