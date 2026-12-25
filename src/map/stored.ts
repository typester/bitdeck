// Larger things kept in the browser, where localStorage has no room for them and a worker no way in.

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    // One more for each change of what is kept: a new version begins empty.
    const asked = indexedDB.open("map", 4);
    // An open page of an older build holds this up until it moves to this one: until then the map does without.
    asked.onblocked = () => reject(new Error("blocked"));
    asked.onupgradeneeded = () => {
      const { result: db } = asked;
      if (db.objectStoreNames.contains("kept")) db.deleteObjectStore("kept");
      db.createObjectStore("kept");
    };
    asked.onsuccess = () => {
      const { result: db } = asked;
      db.onclose = () => (opened = null);
      db.onversionchange = () => {
        db.close();
        opened = null;
      };
      opened = Promise.resolve(db);
      resolve(db);
    };
    asked.onerror = () => {
      opened = null;
      reject(asked.error);
    };
  });
  return opened;
}

/** Null too where nothing can be kept: the map does without. */
async function on<T>(mode: IDBTransactionMode, run: (kept: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const asked = run(db.transaction("kept", mode).objectStore("kept"));
      asked.onsuccess = () => resolve(asked.result);
      asked.onerror = () => reject(asked.error);
    });
  } catch {
    return null;
  }
}

export const stored = async <T>(key: string): Promise<T | null> => (await on("readonly", (kept) => kept.get(key) as IDBRequest<T>)) ?? null;
export const store = (key: string, value: unknown) => on("readwrite", (kept) => kept.put(value, key));
