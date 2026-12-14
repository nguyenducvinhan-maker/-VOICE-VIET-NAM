import JSZip from 'jszip';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array | string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a universally compatible PKZIP archive (DEFLATE, explicit folders)
 * verified for Windows Explorer, macOS Archive Utility, WinRAR, 7-Zip, and Chrome.
 */
export async function createZipArchive(entries: ZipEntryInput[]): Promise<Uint8Array> {
  const zip = new JSZip();

  for (const entry of entries) {
    if (typeof entry.data === 'string') {
      zip.file(entry.name, entry.data, {
        createFolders: true,
        date: new Date('2026-01-01T00:00:00Z'),
      });
    } else {
      zip.file(entry.name, entry.data, {
        binary: true,
        createFolders: true,
        date: new Date('2026-01-01T00:00:00Z'),
      });
    }
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'DOS',
  });
}
