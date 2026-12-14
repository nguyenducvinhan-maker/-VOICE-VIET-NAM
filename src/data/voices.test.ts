import test from 'node:test';
import assert from 'node:assert/strict';
import { VIETNAMESE_VOICES } from './voices';

test('VIETNAMESE_VOICES provides 8 Vietnamese, 4 US English, and 2 UK English voices with unique deterministic seeds', () => {
  assert.equal(VIETNAMESE_VOICES.length, 14);

  const viVoices = VIETNAMESE_VOICES.filter((v) => v.lang === 'vi-VN');
  const usVoices = VIETNAMESE_VOICES.filter((v) => v.lang === 'en-US');
  const gbVoices = VIETNAMESE_VOICES.filter((v) => v.lang === 'en-GB');
  assert.equal(viVoices.length, 8);
  assert.equal(usVoices.length, 4);
  assert.equal(gbVoices.length, 2);

  const enById = new Map([...usVoices, ...gbVoices].map((v) => [v.id, v]));
  assert.equal(enById.get('us-male')?.gender, 'male');
  assert.equal(enById.get('us-male')?.ageGroup, 'adult');
  assert.equal(enById.get('us-female')?.gender, 'female');
  assert.equal(enById.get('us-female')?.ageGroup, 'adult');
  assert.equal(enById.get('gb-male')?.gender, 'male');
  assert.equal(enById.get('gb-male')?.ageGroup, 'adult');
  assert.equal(enById.get('gb-female')?.gender, 'female');
  assert.equal(enById.get('gb-female')?.ageGroup, 'adult');
  assert.equal(enById.get('us-boy')?.gender, 'male');
  assert.equal(enById.get('us-boy')?.ageGroup, 'child');
  assert.equal(enById.get('us-girl')?.gender, 'female');
  assert.equal(enById.get('us-girl')?.ageGroup, 'child');

  const seeds = new Set(VIETNAMESE_VOICES.map((v) => v.voiceSeed));
  assert.equal(seeds.size, VIETNAMESE_VOICES.length);
  for (const voice of VIETNAMESE_VOICES) {
    assert.ok(Number.isInteger(voice.voiceSeed) && voice.voiceSeed > 0);
    assert.ok(voice.speechStyle.trim().length > 10);
  }
});
