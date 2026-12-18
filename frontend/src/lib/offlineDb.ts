import type { CachedResponse, OfflineWrite } from './offlineCache';

const DB_NAME = 'textile-erp-offline';
const DB_VERSION = 2;

export type MetaRecord = {
  key: string;
  accessToken?: string;
  refreshToken?: string | null;
  owner?: string;
  at?: number;
};

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('responses')) {
        db.createObjectStore('responses', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('queue')) {
        db.createObjectStore('queue', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestStore<T>(
  storeName: 'responses' | 'queue' | 'meta',
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
) {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const request = run(tx.objectStore(storeName));
        let result = undefined as T;
        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

export function saveCachedResponse(entry: CachedResponse) {
  return requestStore('responses', 'readwrite', (store) => store.put(entry));
}

export function readCachedResponse(key: string) {
  return requestStore<CachedResponse | undefined>('responses', 'readonly', (store) => store.get(key));
}

export function readAllCachedResponses() {
  return requestStore<CachedResponse[]>('responses', 'readonly', (store) => store.getAll());
}

export function enqueueWrite(entry: OfflineWrite) {
  return requestStore('queue', 'readwrite', (store) => store.put(entry));
}

export function readQueuedWrites() {
  return requestStore<OfflineWrite[]>('queue', 'readonly', (store) => store.getAll());
}

export function removeQueuedWrite(id: string) {
  return requestStore('queue', 'readwrite', (store) => store.delete(id));
}

export function saveMeta(entry: MetaRecord) {
  return requestStore('meta', 'readwrite', (store) => store.put(entry));
}

export function readMeta(key: string) {
  return requestStore<MetaRecord | undefined>('meta', 'readonly', (store) => store.get(key));
}
