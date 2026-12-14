import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeVoiceSamplePcm,
  applyVoiceCloneDsp,
  decodeWavPcm16,
  encodeWavPcm16,
  pitchShiftFloat32,
} from './voiceCloneDsp.ts';

function generateSinePcm(freqHz: number, sampleRate: number, seconds: number): Float32Array {
  const len = Math.round(sampleRate * seconds);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = 0.45 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

test('encodeWavPcm16 and decodeWavPcm16 round-trip PCM mono audio accurately', () => {
  const sampleRate = 16000;
  const pcm = generateSinePcm(200, sampleRate, 0.25);
  const wav = encodeWavPcm16(pcm, sampleRate);
  const decoded = decodeWavPcm16(wav);
  assert.equal(decoded.sampleRate, sampleRate);
  assert.equal(decoded.samples.length, pcm.length);
  let maxErr = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    maxErr = Math.max(maxErr, Math.abs(decoded.samples[i] - pcm[i]));
  }
  assert.ok(maxErr < 0.001, `Expected round-trip error < 0.001, got ${maxErr}`);
});

test('pitchShiftFloat32 preserves output buffer length across upward and downward shifts', () => {
  const sampleRate = 22050;
  const pcm = generateSinePcm(180, sampleRate, 0.4);
  const deeper = pitchShiftFloat32(pcm, sampleRate, -4.5);
  const brighter = pitchShiftFloat32(pcm, sampleRate, 3.0);
  assert.equal(deeper.length, pcm.length);
  assert.equal(brighter.length, pcm.length);
});

test('applyVoiceCloneDsp transforms WAV buffer cleanly without corrupting RIFF header', () => {
  const sampleRate = 16000;
  const pcm = generateSinePcm(185, sampleRate, 0.3);
  const wav = encodeWavPcm16(pcm, sampleRate);
  const cloned = applyVoiceCloneDsp(wav, {
    pitchSemitones: -3.5,
    warmthDb: 4.0,
    clarityDb: 1.5,
  });
  const decoded = decodeWavPcm16(cloned);
  assert.equal(decoded.sampleRate, sampleRate);
  assert.equal(decoded.samples.length, pcm.length);
});

test('analyzeVoiceSamplePcm detects lower F0 and negative semitone shift for deep voice vs bright voice', () => {
  const sampleRate = 16000;
  const deepVoice = generateSinePcm(110, sampleRate, 0.8);
  const brightVoice = generateSinePcm(230, sampleRate, 0.8);

  const deepSig = analyzeVoiceSamplePcm(deepVoice, sampleRate);
  const brightSig = analyzeVoiceSamplePcm(brightVoice, sampleRate);

  assert.ok(
    Math.abs(deepSig.measuredF0Hz - 110) <= 6,
    `Expected ~110Hz, got ${deepSig.measuredF0Hz}`
  );
  assert.ok(
    Math.abs(brightSig.measuredF0Hz - 230) <= 8,
    `Expected ~230Hz, got ${brightSig.measuredF0Hz}`
  );
  assert.ok(deepSig.pitchSemitones < 0, 'Deep voice should shift downward');
  assert.ok(brightSig.pitchSemitones > 0, 'Bright voice should shift upward');
});
