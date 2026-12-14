import type { Article } from '../types/reader';

const DB_NAME = 'voice_vn_library_v1';
const STORE_NAME = 'library_state';
const ARTICLES_RECORD_KEY = 'articles_list';
const LOCAL_STORAGE_MAX_BYTES = 1_800_000;

function openLibraryDb(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error ?? new Error('Không thể mở cơ sở dữ liệu thư viện.'));
  });
}

export async function loadArticlesFromLibraryDb(): Promise<Article[] | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ARTICLES_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (Array.isArray(val) && val.length > 0) {
          resolve(val as Article[]);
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

export async function saveArticlesToLibraryDb(articles: Article[]): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(articles, ARTICLES_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IndexedDB storage errors gracefully
  }
}

export function safeSaveArticlesToLocalStorage(storageKey: string, articles: Article[]): void {
  try {
    const serialized = JSON.stringify(articles);
    if (serialized.length <= LOCAL_STORAGE_MAX_BYTES) {
      localStorage.setItem(storageKey, serialized);
    }
  } catch {
    // QuotaExceededError is ignored because full library is persisted in IndexedDB
  }
}

export function safeSaveToLocalStorage(storageKey: string, value: unknown): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
