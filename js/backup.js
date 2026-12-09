// Backup files: build, check and read them back. Pure functions only.
import { ACCOUNT_TYPES, SCHEMA_VERSION, emptyState } from './defaults.js';
import { isDateStr } from './money.js';
import { byId } from './model.js';

const APP_TAG = 'duit-money';
const LISTS = ['accounts', 'categories', 'transactions', 'budgets', 'recurring', 'goals', 'debts'];
const TX_TYPES = ['expense', 'income', 'transfer'];

/** The PIN never goes into a backup, so restoring after "Forgot PIN" can't lock you out again. */
const withoutPin = (settings) => ({ ...settings, pinHash: '', pinSalt: '' });

export function makeBackup(state, exportedAt) {
  const data = { ...state, settings: withoutPin(state.settings) };
  return JSON.stringify({ app: APP_TAG, version: SCHEMA_VERSION, exportedAt, data }, null, 1);
}

/** For restoring a file: same checks as parseBackup, minus any PIN it carries. */
export function parseBackupFile(text) {
  const parsed = parseBackup(text);
  return parsed.error ? parsed : { state: { ...parsed.state, settings: withoutPin(parsed.state.settings) } };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const isInt = (v) => Number.isInteger(v);

function checkTransaction(t, accounts, i) {
  const where = `Entry ${i + 1}`;
  if (!isObj(t) || !isStr(t.id)) return `${where} is damaged.`;
  if (!TX_TYPES.includes(t.type)) return `${where} has an unknown type.`;
  if (!isInt(t.amount) || t.amount <= 0) return `${where} has a bad amount.`;
  if (t.fee != null && (!isInt(t.fee) || t.fee < 0)) return `${where} has a bad fee.`;
  if (!isDateStr(t.date)) return `${where} has a bad date.`;
  if (!byId(accounts, t.accountId)) return `${where} points to a missing account.`;
  if (t.type === 'transfer' && !byId(accounts, t.toAccountId)) return `${where} points to a missing account.`;
  return null;
}

/** Read a backup file's text. Returns { state } or { error } with a plain explanation. */
export function parseBackup(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'This file is not a backup from this app.' };
  }
  const data = isObj(raw) && raw.app === APP_TAG ? raw.data : raw;
  if (!isObj(data) || !Array.isArray(data.accounts) || !Array.isArray(data.transactions)) {
    return { error: 'This file is not a backup from this app.' };
  }
  if ((data.version || 1) > SCHEMA_VERSION) return { error: 'This backup comes from a newer version of the app.' };
  const base = emptyState();
  const state = { ...base, version: SCHEMA_VERSION, settings: { ...base.settings, ...(isObj(data.settings) ? data.settings : {}) } };
  for (const key of LISTS) state[key] = Array.isArray(data[key]) ? data[key] : [];
  if (!Array.isArray(data.categories) || data.categories.length === 0) state.categories = base.categories;
  for (const a of state.accounts) {
    if (!isObj(a) || !isStr(a.id) || !isStr(a.name) || !ACCOUNT_TYPES[a.type] || !isInt(a.opening ?? 0)) return { error: 'An account in this backup is damaged.' };
  }
  for (const c of state.categories) {
    if (!isObj(c) || !isStr(c.id) || !isStr(c.name) || !['expense', 'income'].includes(c.kind)) return { error: 'A category in this backup is damaged.' };
  }
  for (let i = 0; i < state.transactions.length; i += 1) {
    const error = checkTransaction(state.transactions[i], state.accounts, i);
    if (error) return { error };
  }
  for (const g of state.goals) if (!isObj(g) || !Array.isArray(g.entries)) return { error: 'A savings goal in this backup is damaged.' };
  for (const d of state.debts) if (!isObj(d) || !Array.isArray(d.payments)) return { error: 'A debt record in this backup is damaged.' };
  return { state };
}

// ---------- spreadsheet export ----------

function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running a cell as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(state) {
  const name = (list, id) => byId(list, id)?.name || '';
  const header = ['Date', 'Type', 'Amount (RM)', 'Fee (RM)', 'Account', 'To account', 'Category', 'Method', 'Instalments', 'Note'];
  const rows = [...state.transactions]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((t) => [
      t.date,
      t.type === 'expense' ? 'Money out' : t.type === 'income' ? 'Money in' : 'Transfer',
      (t.amount / 100).toFixed(2),
      ((t.fee || 0) / 100).toFixed(2),
      name(state.accounts, t.accountId),
      name(state.accounts, t.toAccountId),
      name(state.categories, t.categoryId),
      t.method || '',
      t.instalments ? `${t.instalments.count}x from ${t.instalments.firstDue}` : '',
      t.note || '',
    ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
