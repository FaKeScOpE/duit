// The one place app data is read from and written to (this phone's local storage).
import { emptyState } from './defaults.js';
import { parseBackup } from './backup.js';

const KEY = 'duit.v1';
const UI_KEY = 'duit.ui';

let state = null;
const listeners = new Set();
let onSaveError = () => {};

/** Load saved data. A damaged save is kept aside, never thrown away. */
export function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    state = emptyState();
    return { unavailable: true };
  }
  if (!raw) {
    state = emptyState();
    return { fresh: true };
  }
  const parsed = parseBackup(raw);
  if (parsed.error) {
    try { localStorage.setItem(`${KEY}.damaged-${Date.now()}`, raw); } catch { /* storage full: the original key still holds it */ }
    state = emptyState();
    return { damaged: true };
  }
  state = parsed.state;
  return {};
}

export const get = () => state;

/** Apply an action result. Returns the error text, or null when saved. */
export function apply(result) {
  if (result.error) return result.error;
  replace(result.state);
  return null;
}

let version = 0;
/** Goes up on every change, so an old Undo can tell that something else changed since. */
export const getVersion = () => version;

export function replace(next) {
  state = next;
  version += 1;
  persist();
  listeners.forEach((fn) => fn(state));
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    onSaveError(err);
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSaveErrorHandler(fn) {
  onSaveError = fn;
}

/** Ask the browser not to clear our storage when space runs low. */
export async function requestPersistence() {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

// Small screen preferences (last account used etc.) that are not worth backing up.
export function uiPref(key, fallback) {
  try {
    const prefs = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
    return prefs[key] ?? fallback;
  } catch {
    return fallback;
  }
}

export function setUiPref(key, value) {
  try {
    const prefs = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
    localStorage.setItem(UI_KEY, JSON.stringify({ ...prefs, [key]: value }));
  } catch { /* preferences are optional */ }
}
