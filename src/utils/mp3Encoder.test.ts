import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWavPcm16 } from './voiceCloneDsp';
import {
  convertWavToMp3,
  encodeFloat32ToMp3,
  snapToSupportedMp3Rate,
} from './mp3Encoder';

function buildSineWaveFloat32(sampleRate: number, durationSec: number, freqHz = 440): Float32Array {
  const len = Math.round(sampleRate * durationSec);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    samples[i] = 0.4 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return samples;
}

function assertHasValidMpegFrameSync(bytes: Uint8Array): void {
  assert.ok(bytes.length > 200, `Expected substantial MP3 output, got ${bytes.length} bytes`);
  assert.equal(bytes[0], 0xff, 'First byte must be MPEG frame sync 0xFF');
  assert.equal(bytes[1] & 0xe0, 0xe0, 'Second byte top 3 bits must match MPEG frame sync');
}

test('convertWavToMp3 encodes 22050 Hz Piper-style WAV into valid MP3 bytes', () => {
  const samples = buildSineWaveFloat32(22050, 0.35, 330);
  const wav = encodeWavPcm16(samples, 22050);
  const mp3 = convertWavToMp3(wav, 128);
  assertHasValidMpegFrameSync(mp3);
});

test('convertWavToMp3 encodes 24000 Hz Gemini-style WAV into valid MP3 bytes', () => {
  const samples = buildSineWaveFloat32(24000, 0.35, 520);
  const wav = encodeWavPcm16(samples, 24000);
  const mp3 = convertWavToMp3(wav, 128);
  assertHasValidMpegFrameSync(mp3);
});

test('encodeFloat32ToMp3 encodes microphone 48000 Hz and resamples non-standard rates cleanly', () => {
  const mp3Native = encodeFloat32ToMp3(buildSineWaveFloat32(48000, 0.25), 48000, 128);
  assertHasValidMpegFrameSync(mp3Native);

  assert.equal(snapToSupportedMp3Rate(19000), 16000);
  const mp3Resampled = encodeFloat32ToMp3(buildSineWaveFloat32(19000, 0.25), 19000, 128);
  assertHasValidMpegFrameSync(mp3Resampled);
});

test('convertWavToMp3 rejects invalid WAV buffers cleanly', () => {
  assert.throws(() => convertWavToMp3(new Uint8Array(10)), /không hợp lệ/i);
  assert.throws(() => convertWavToMp3(new Uint8Array(64)), /RIFF\/WAVE/i);
});
