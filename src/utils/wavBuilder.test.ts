import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeWavBuffers } from './wavBuilder';

function createDummyWav(pcmBytes: number[]): Uint8Array {
  const dataSize = pcmBytes.length;
  const buf = new Uint8Array(44 + dataSize);
  const riff = 'RIFF';
  const wave = 'WAVE';
  const fmt = 'fmt ';
  const data = 'data';

  for (let i = 0; i < 4; i += 1) {
    buf[i] = riff.charCodeAt(i);
    buf[8 + i] = wave.charCodeAt(i);
    buf[12 + i] = fmt.charCodeAt(i);
    buf[36 + i] = data.charCodeAt(i);
  }

  const view = new DataView(buf.buffer);
  view.setUint32(4, 36 + dataSize, true);
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1
  view.setUint32(24, 24000, true); // SampleRate
  view.setUint32(28, 48000, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < pcmBytes.length; i += 1) {
    buf[44 + i] = pcmBytes[i];
  }
  return buf;
}

test('mergeWavBuffers combines multiple WAV clips and updates RIFF/data sizes', () => {
  const wav1 = createDummyWav([1, 2, 3, 4]);
  const wav2 = createDummyWav([5, 6, 7, 8, 9, 10]);
  const merged = mergeWavBuffers([wav1, wav2]);

  assert.equal(merged.length, 44 + 10);
  const view = new DataView(merged.buffer);
  assert.equal(view.getUint32(4, true), 36 + 10);
  assert.equal(view.getUint32(40, true), 10);
  assert.deepEqual(Array.from(merged.slice(44)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
