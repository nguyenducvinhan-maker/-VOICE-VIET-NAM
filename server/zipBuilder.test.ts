import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { crc32, createZipArchive } from './zipBuilder';

test('crc32 produces standard IEEE 802.3 checksum', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('createZipArchive writes valid DEFLATE zip extractable by JSZip', async () => {
  const zipBytes = await createZipArchive([
    { name: 'manifest.json', data: '{"manifest_version":3}' },
    { name: 'icons/icon16.png', data: Uint8Array.from([137, 80, 78, 71]) },
    { name: 'hello.txt', data: 'Xin chào Việt Nam' },
  ]);

  // Verify PK\x03\x04 magic signature
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);

  const parsed = await JSZip.loadAsync(zipBytes);
  assert.equal(await parsed.file('manifest.json')?.async('string'), '{"manifest_version":3}');
  assert.equal(await parsed.file('hello.txt')?.async('string'), 'Xin chào Việt Nam');
  const icon = await parsed.file('icons/icon16.png')?.async('uint8array');
  assert.deepEqual(Array.from(icon ?? []), [137, 80, 78, 71]);
});
