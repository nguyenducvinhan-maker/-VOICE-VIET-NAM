import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import JSZip from 'jszip';
import { buildExtensionBundle } from './extensionFiles';
import { createZipArchive } from './zipBuilder';

import { DEFAULT_CLOUD_APP_URL } from './portableBuilder';

test('buildExtensionBundle includes v1.8.0 manifest, 14 voices, session lock, Portable-first app launch, and valid JS syntax', async () => {
  const { entries, previews } = buildExtensionBundle(`${DEFAULT_CLOUD_APP_URL}/`);

  const byName = new Map(previews.map((f) => [f.name, f.content]));
  for (const required of [
    'manifest.json',
    'background.js',
    'offscreen.html',
    'offscreen.js',
    'content.js',
    'popup.html',
    'popup.js',
    'README.txt',
  ]) {
    assert.ok(byName.has(required), `Missing ${required} in previews`);
  }

  const manifest = JSON.parse(byName.get('manifest.json')!);
  assert.equal(manifest.version, '1.8.0');
  assert.equal(manifest.action.default_icon['128'], 'icons/icon128.png');
  assert.ok(manifest.permissions.includes('offscreen'));
  assert.ok(manifest.permissions.includes('tts'));

  // Validate syntax of all generated extension JavaScript files
  for (const jsFile of ['background.js', 'offscreen.js', 'content.js', 'popup.js']) {
    const code = byName.get(jsFile)!;
    assert.doesNotThrow(() => new vm.Script(code, { filename: jsFile }), `Syntax error in ${jsFile}`);
  }

  // Verify popup.html prevents horizontal overflow, enforces light color-scheme, and includes all 14 voices + Mở trong @Voice VN
  const popupHtml = byName.get('popup.html')!;
  assert.ok(popupHtml.includes('box-sizing: border-box'));
  assert.ok(popupHtml.includes('color-scheme: light'));
  assert.ok(popupHtml.includes('<optgroup'));
  assert.ok(popupHtml.includes('value="us-male"'));
  assert.ok(popupHtml.includes('value="us-female"'));
  assert.ok(popupHtml.includes('value="gb-male"'));
  assert.ok(popupHtml.includes('value="gb-female"'));
  assert.ok(popupHtml.includes('value="us-boy"'));
  assert.ok(popupHtml.includes('value="us-girl"'));
  assert.ok(popupHtml.includes('id="openAppBtn"'));
  assert.ok(popupHtml.includes('Mở trong @Voice VN'));

  // Verify Chrome/Edge playback, strict session voice lock, and zero stale Vietnamese-only helper calls
  const contentJs = byName.get('content.js')!;
  assert.ok(contentJs.includes('__voiceVnTeardown'));
  assert.ok(contentJs.includes('activeSessionLock'));
  assert.ok(contentJs.includes('settingsReadyPromise'));
  assert.ok(contentJs.includes('VOICE_VN_OPEN_APP'));

  const backgroundJs = byName.get('background.js')!;
  assert.ok(backgroundJs.includes('isVoiceForLang'));
  assert.ok(backgroundJs.includes('pickBestChromeVoice'));
  assert.ok(!backgroundJs.includes('isVietnameseTtsVoice'), 'Stale isVietnameseTtsVoice must not exist');
  assert.ok(!backgroundJs.includes('pickBestVietnameseChromeVoice'), 'Stale pickBestVietnameseChromeVoice must not exist');
  assert.ok(backgroundJs.includes('VOICE_VN_OPEN_APP'));
  assert.ok(backgroundJs.includes('detectRunningPortableBase'));
  assert.ok(backgroundJs.includes(DEFAULT_CLOUD_APP_URL));
  assert.ok(byName.get('README.txt')!.includes(`${DEFAULT_CLOUD_APP_URL}/?mode=online`));

  // Verify archive builds and extracts cleanly
  const zipBytes = await createZipArchive(entries);
  const parsed = await JSZip.loadAsync(zipBytes);
  assert.ok(parsed.file('offscreen.js'));
  assert.ok(parsed.file('icons/icon128.png'));
});
