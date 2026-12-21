import { t } from './i18n.ts';

/** Background images live in IndexedDB because they are too large for extension storage. */
const DB_NAME = 'atria';
const STORE = 'images';
const MAX_EDGE = 3840;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const loadImage = (id: string): Promise<Blob | undefined> =>
  withStore<Blob | undefined>('readonly', (store) => store.get(id));

/** Stores a new image beside the current one; settings decide when it takes its place. */
export async function saveImage(file: Blob): Promise<{ id: string } & Brightness> {
  const { blob, luminance, opacity } = await prepareImage(file);
  const id = crypto.randomUUID();
  await putImage(id, blob);
  return { id, luminance, opacity };
}

export const putImage = (id: string, blob: Blob) =>
  withStore('readwrite', (store) => store.put(blob, id));

/** Removes one stored image, for uploads that were cancelled or replaced. */
export async function removeImage(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id));
}

/** Removes every stored image except this one, such as leftovers from an interrupted upload. */
export async function pruneImages(id: string): Promise<void> {
  await withStore('readwrite', (store) => {
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      for (const key of keys.result) {
        if (key !== id) store.delete(key);
      }
    };
    return keys;
  });
}

/** Leaves this image as the only one, or none. */
export async function replaceImages(image: { id: string; blob: Blob } | null): Promise<void> {
  await withStore('readwrite', (store) => {
    const cleared = store.clear();
    return image ? (store.put(image.blob, image.id) as IDBRequest) : cleared;
  });
}

/** Shrinks oversized photos, which would slow down every new tab, and measures brightness. */
export async function prepareImage(file: Blob): Promise<{ blob: Blob } & Brightness> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(t('image.unreadable'));
  }
  try {
    const brightness = measureBrightness(draw(bitmap, 32, 32).getImageData(0, 0, 32, 32).data);
    const scale = MAX_EDGE / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return { blob: file, ...brightness };
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const blob = await draw(bitmap, width, height).canvas.convertToBlob({
      type: 'image/webp',
      quality: 0.88,
    });
    return { blob, ...brightness };
  } finally {
    bitmap.close();
  }
}

function draw(bitmap: ImageBitmap, width: number, height: number) {
  const context = new OffscreenCanvas(width, height).getContext('2d');
  if (!context) throw new Error(t('image.unsupported'));
  context.drawImage(bitmap, 0, 0, width, height);
  return context;
}

/**
 * How bright an image is on its own: `luminance` as if it lay on black, and `opacity` for how much
 * of what is behind it shows through. Both are 0 to 1. The background color can change later, so it
 * is mixed in only when the page is painted, see `paintFrom`.
 */
export interface Brightness {
  luminance: number;
  opacity: number;
}

export function measureBrightness(rgba: Uint8ClampedArray): Brightness {
  let luminance = 0;
  let opacity = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]! / 255;
    luminance += alpha * (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!);
    opacity += alpha;
  }
  const pixels = rgba.length / 4;
  return { luminance: luminance / pixels / 255, opacity: opacity / pixels };
}
