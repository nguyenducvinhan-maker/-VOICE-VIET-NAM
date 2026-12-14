function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeUint32LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let str = '';
  for (let i = 0; i < length; i += 1) {
    str += String.fromCharCode(bytes[offset + i]);
  }
  return str;
}

export interface ParsedWav {
  header: Uint8Array;
  pcmData: Uint8Array;
  dataOffset: number;
}

export function extractWavData(wav: Uint8Array): ParsedWav {
  if (wav.length < 44 || readAscii(wav, 0, 4) !== 'RIFF' || readAscii(wav, 8, 4) !== 'WAVE') {
    throw new Error('Dữ liệu âm thanh WAV không hợp lệ.');
  }

  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkId = readAscii(wav, offset, 4);
    const chunkSize = readUint32LE(wav, offset + 4);
    if (chunkId === 'data') {
      const dataStart = offset + 8;
      const dataEnd = Math.min(wav.length, dataStart + chunkSize);
      return {
        header: wav.slice(0, 44),
        pcmData: wav.slice(dataStart, dataEnd),
        dataOffset: dataStart,
      };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  // Fallback to standard 44-byte WAV header
  return {
    header: wav.slice(0, 44),
    pcmData: wav.slice(44),
    dataOffset: 44,
  };
}

export function mergeWavBuffers(wavBuffers: Uint8Array[]): Uint8Array {
  if (wavBuffers.length === 0) {
    throw new Error('Không có đoạn âm thanh nào để ghép.');
  }

  const parsedList = wavBuffers.map(extractWavData);
  if (parsedList.length === 1) {
    return wavBuffers[0];
  }

  const totalPcmLength = parsedList.reduce((sum, item) => sum + item.pcmData.length, 0);
  const firstHeader = parsedList[0].header;

  // Build normalized 44-byte RIFF WAV header from first clip's format metadata
  const merged = new Uint8Array(44 + totalPcmLength);
  merged.set(firstHeader.slice(0, 44), 0);

  // Ensure 'data' chunk marker at bytes 36..40
  merged[36] = 'd'.charCodeAt(0);
  merged[37] = 'a'.charCodeAt(0);
  merged[38] = 't'.charCodeAt(0);
  merged[39] = 'a'.charCodeAt(0);

  writeUint32LE(merged, 4, 36 + totalPcmLength);
  writeUint32LE(merged, 40, totalPcmLength);

  let writeOffset = 44;
  for (const item of parsedList) {
    merged.set(item.pcmData, writeOffset);
    writeOffset += item.pcmData.length;
  }

  return merged;
}
