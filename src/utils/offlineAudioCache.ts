const DB_NAME = 'voice_vn_offline_audio_v1';
const STORE_NAME = 'clips';

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Không thể mở bộ nhớ đệm âm thanh.'));
  });
}

export function buildAudioCacheKey(
  engine: string,
  voiceId: string,
  modelId: string,
  text: string
): string {
  return `${engine}::${modelId}::${voiceId}::${text.trim()}`;
}

export async function getCachedSentenceAudio(key: string): Promise<Uint8Array | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof ArrayBuffer) {
          resolve(new Uint8Array(val));
        } else if (val instanceof Uint8Array) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedSentenceAudio(
  key: string,
  wavBytes: Uint8Array
): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const copy = wavBytes.slice().buffer;
      store.put(copy, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore quota errors gracefully
  }
}

export async function countCachedSentences(keys: string[]): Promise<number> {
  if (!keys.length) return 0;
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let hits = 0;
      let pending = keys.length;
      for (const key of keys) {
        const req = store.getKey(key);
        req.onsuccess = () => {
          if (req.result !== undefined) hits += 1;
          pending -= 1;
          if (pending === 0) resolve(hits);
        };
        req.onerror = () => {
          pending -= 1;
          if (pending === 0) resolve(hits);
        };
      }
    });
  } catch {
    return 0;
  }
}

export async function clearAudioCache(): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}
