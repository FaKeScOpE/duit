// Receipt photos. Kept in IndexedDB (photos are too big for localStorage); entries only hold their ids.
import { newId } from './money.js';

const DB_NAME = 'duit-receipts';
const STORE = 'photos';
const MAX_SIDE = 1400; // px: still readable for small print, ~150-300 KB as JPEG
const QUALITY = 0.72;

let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not open photo storage.'));
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

/** Run one request in its own transaction; resolves with the request's result once committed. */
function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    tx.onerror = () => reject(tx.error || new Error('Photo storage failed.'));
    tx.onabort = () => reject(tx.error || new Error('Photo storage is full.'));
  }));
}

/** Shrink a photo from the camera or library to a JPEG blob. */
async function shrink(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo.');
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('This photo could not be read. Try a screenshot of it instead.');
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))), 'image/jpeg', QUALITY));
}

/** Save a photo file. Returns its id. */
export async function addReceipt(file) {
  const blob = await shrink(file);
  const id = `rc-${newId()}`;
  await run('readwrite', (s) => s.put(blob, id));
  return id;
}

const getReceipt = (id) => run('readonly', (s) => s.get(id));

const urlCache = new Map();
/** An object URL for showing a receipt; cached so thumbnails don't make a new URL on every render. */
export async function receiptUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await getReceipt(id).catch(() => null);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

/** Delete photos no entry points to any more. Run at start-up, so Undo still works during a visit. */
export async function removeUnused(getState) {
  const ids = await run('readonly', (s) => s.getAllKeys());
  // Read the state after listing, so a photo added meanwhile is never treated as unused.
  const used = new Set(getState().transactions.flatMap((t) => t.receipts || []));
  const unused = ids.filter((id) => !used.has(id));
  for (const id of unused) await run('readwrite', (s) => s.delete(id));
  return unused.length;
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** All photos used by entries, as { map: { id: dataURL }, missing } for putting in a backup file. */
export async function exportReceipts(state) {
  const map = {};
  let missing = 0;
  for (const id of new Set(state.transactions.flatMap((t) => t.receipts || []))) {
    const blob = await getReceipt(id).catch(() => null);
    if (blob) map[id] = await toDataUrl(blob);
    else missing += 1;
  }
  return { map, missing };
}

const RECEIPT_ID = /^rc-[\w-]+$/;
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Put photos from a backup file back. Skips anything that is not an image data URL with a receipt id. */
export async function importReceipts(map) {
  if (!map || typeof map !== 'object') return 0;
  let n = 0;
  for (const [id, dataUrl] of Object.entries(map)) {
    if (!RECEIPT_ID.test(id) || typeof dataUrl !== 'string' || !IMAGE_DATA_URL.test(dataUrl)) continue;
    const blob = await (await fetch(dataUrl)).blob();
    await run('readwrite', (s) => s.put(blob, id));
    n += 1;
  }
  return n;
}
