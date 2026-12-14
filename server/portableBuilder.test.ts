import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  buildPortableScripts,
  buildPortableZip,
  DEFAULT_CLOUD_APP_URL,
} from './portableBuilder';

test('buildPortableScripts includes updated cloud URL, mobile online guide, and zero-dependency Windows launcher', () => {
  const scripts = buildPortableScripts(DEFAULT_CLOUD_APP_URL);
  assert.ok(scripts.configEnv.includes(`CLOUD_APP_URL=${DEFAULT_CLOUD_APP_URL}`));
  assert.ok(scripts.windowsBat.includes('portable-server.ps1'));
  assert.ok(scripts.windowsBat.includes('portable-server.mjs'));
  assert.ok(!scripts.windowsBat.includes('-RootDir'));
  assert.ok(scripts.windowsBat.includes('ROOT_DIR=%ROOT_DIR:~0,-1%'));
  assert.ok(scripts.windowsBat.includes('\r\n'));
  assert.ok(scripts.powershellServer.includes('System.Net.HttpListener'));
  assert.ok(scripts.powershellServer.includes('-LiteralPath'));
  assert.ok(!scripts.powershellServer.includes('$Args'));
  assert.ok(scripts.powershellServer.includes('Tls12'));
  assert.ok(scripts.powershellServer.includes('browser-profile'));
  assert.ok(scripts.readmeTxt.includes(DEFAULT_CLOUD_APP_URL));
  assert.ok(scripts.readmeTxt.includes(`${DEFAULT_CLOUD_APP_URL}/?mode=online`));
});

test('buildPortableZip packages app, extension, launchers, and excludes aistudio scratch assets', async () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-vn-dist-'));
  try {
    fs.mkdirSync(path.join(tmpDist, 'assets', 'aistudio'), { recursive: true });
    fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html><html><body>OK</body></html>');
    fs.writeFileSync(path.join(tmpDist, 'assets', 'app.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(tmpDist, 'assets', 'aistudio', 'debug.png'), 'secret-screenshot');

    const { zipBytes, fileCount } = await buildPortableZip({
      distDir: tmpDist,
      cloudAppUrl: `${DEFAULT_CLOUD_APP_URL}/`,
    });

    assert.ok(fileCount >= 18);
    assert.equal(zipBytes[0], 0x50);
    assert.equal(zipBytes[1], 0x4b);

    const parsed = await JSZip.loadAsync(zipBytes);
    assert.ok(parsed.file('VoiceVN-Portable/Chay-VoiceVN-Windows.bat'));
    assert.ok(parsed.file('VoiceVN-Portable/Chay-VoiceVN-MacOS.command'));
    assert.ok(parsed.file('VoiceVN-Portable/Chay-VoiceVN-Linux.sh'));
    assert.ok(parsed.file('VoiceVN-Portable/server/portable-server.ps1'));
    assert.ok(parsed.file('VoiceVN-Portable/server/portable-server.mjs'));
    assert.ok(parsed.file('VoiceVN-Portable/app/index.html'));
    assert.ok(parsed.file('VoiceVN-Portable/app/assets/app.js'));
    assert.ok(parsed.file('VoiceVN-Portable/extension/manifest.json'));
    assert.ok(parsed.file('VoiceVN-Portable/data/.keep'));
    assert.equal(parsed.file('VoiceVN-Portable/app/assets/aistudio/debug.png'), null);
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
