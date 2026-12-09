// Backup files: build, check and read them back. Pure functions only.
import { ACCOUNT_TYPES, NEW_CATEGORY_IDS, REMINDER_REPEATS, SCHEMA_VERSION, defaultCategories, emptyState } from './defaults.js';
import { formatRM, isDateStr } from './money.js';
import { byId } from './model.js';

const APP_TAG = 'duit-money';
const LISTS = ['accounts', 'categories', 'transactions', 'budgets', 'recurring', 'goals', 'debts', 'reminders'];
const TX_TYPES = ['expense', 'income', 'transfer'];

/** The PIN never goes into a backup, so restoring after "Forgot PIN" can't lock you out again. */
const withoutPin = (settings) => ({ ...settings, pinHash: '', pinSalt: '' });

/** `receipts` is an optional { id: dataURL } map of receipt photos. */
export function makeBackup(state, exportedAt, receipts = null) {
  const data = { ...state, settings: withoutPin(state.settings) };
  const file = { app: APP_TAG, version: SCHEMA_VERSION, exportedAt, data };
  if (receipts && Object.keys(receipts).length) file.receipts = receipts;
  return JSON.stringify(file, null, 1);
}

/** For restoring a file: same checks as parseBackup, minus any PIN it carries. */
export function parseBackupFile(text) {
  const parsed = parseBackup(text);
  if (parsed.error) return parsed;
  let receipts = null;
  try { receipts = JSON.parse(text).receipts || null; } catch { /* parseBackup already read it */ }
  return { state: { ...parsed.state, settings: withoutPin(parsed.state.settings) }, receipts };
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
  if (t.receipts != null && (!Array.isArray(t.receipts) || t.receipts.length > 6 || !t.receipts.every(isStr))) return `${where} has a damaged receipt list.`;
  if ((t.goalId != null && !isStr(t.goalId)) || (t.taxRelief != null && !isStr(t.taxRelief))) return `${where} is damaged.`;
  return null;
}

/** Data saved before a category was added gets it once; one you later delete is not brought back. */
function addNewCategories(state) {
  const done = new Set(Array.isArray(state.settings.catsAdded) ? state.settings.catsAdded : []);
  const todo = NEW_CATEGORY_IDS.filter((id) => !done.has(id));
  if (!todo.length) return;
  const have = new Set(state.categories.map((c) => c.id));
  const add = defaultCategories().filter((c) => todo.includes(c.id) && !have.has(c.id));
  state.categories = [...state.categories, ...add];
  state.settings = { ...state.settings, catsAdded: [...done, ...todo] };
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
  // Only the saved data can say which new categories it already has.
  state.settings.catsAdded = Array.isArray(data.settings?.catsAdded) ? data.settings.catsAdded : [];
  for (const key of LISTS) state[key] = Array.isArray(data[key]) ? data[key] : [];
  if (!Array.isArray(data.categories) || data.categories.length === 0) state.categories = base.categories;
  addNewCategories(state);
  for (const a of state.accounts) {
    if (!isObj(a) || !isStr(a.id) || !isStr(a.name) || !ACCOUNT_TYPES[a.type] || !isInt(a.opening ?? 0)) return { error: 'An account in this backup is damaged.' };
    if (a.openingBills != null && (!Array.isArray(a.openingBills) || !a.openingBills.every((b) => isObj(b) && isDateStr(b.due) && isInt(b.amount) && b.amount > 0))) {
      return { error: 'An account in this backup has damaged bills.' };
    }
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
  for (const r of state.reminders) {
    const okReminder = isObj(r) && isStr(r.id) && isStr(r.name) && isDateStr(r.date) && REMINDER_REPEATS[r.repeat] && isInt(r.lead) && r.lead >= 0 && r.lead <= 365;
    if (!okReminder) return { error: 'A reminder in this backup is damaged.' };
  }
  for (const g of state.goals) if (g.monthly != null && (!isInt(g.monthly) || g.monthly < 0)) return { error: 'A savings goal in this backup is damaged.' };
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

// ---------- calendar export (.ics) ----------
// A home-screen web app can't send its own notifications on iPhone, so reminders and bills
// go into the Calendar app, which alerts on time.

const ICS_RULES = {
  weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', monthly: 'FREQ=MONTHLY',
  quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY',
};

const BACKSLASH = String.fromCharCode(92);
const icsText = (s) => String(s ?? '').replace(/[\\;,]/g, (c) => BACKSLASH + c).replace(/\r?\n/g, `${BACKSLASH}n`);
const icsDate = (d) => d.replace(/-/g, '');

function icsEvent({ uid, date, title, rule, alarmDays, note, stamp }) {
  const end = new Date(`${date}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const lines = [
    'BEGIN:VEVENT', `UID:${uid}@duit`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(date)}`, `DTEND;VALUE=DATE:${end.toISOString().slice(0, 10).replace(/-/g, '')}`,
    `SUMMARY:${icsText(title)}`,
  ];
  if (rule) lines.push(`RRULE:${rule}`);
  if (note) lines.push(`DESCRIPTION:${icsText(note)}`);
  // All-day events start at midnight: 9am on the day is +9h, 9am n days before is -(n-1) days 15h.
  const trigger = alarmDays ? `-P${alarmDays - 1}DT15H` : 'PT9H';
  lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:${trigger}`, 'END:VALARM', 'END:VEVENT');
  return lines;
}

/**
 * Monthly rules on the 29th-31st: calendars skip months without that day, so ask for
 * "that day, or the month's last day if shorter" (the same thing the app does).
 */
function monthEndSafe(rule, day) {
  if (!rule || !rule.startsWith('FREQ=MONTHLY') || !(day > 28)) return rule;
  const days = Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',');
  return `${rule};BYMONTHDAY=${days};BYSETPOS=-1`;
}

/** Reminders, repeating bills and card due days as one calendar file. */
export function toICS(state, today, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const fmt = (sen) => formatRM(sen).replace(/\s/g, ' '); // plain spaces for calendar apps
  const events = [];
  for (const r of state.reminders || []) {
    if (r.done) continue;
    const rule = r.repeat === 'yearly' ? 'FREQ=YEARLY' : r.repeat === 'monthly' ? 'FREQ=MONTHLY' : '';
    events.push(icsEvent({ uid: `rem-${r.id}`, date: r.date, title: r.name, rule, alarmDays: r.lead, note: r.note, stamp }));
  }
  for (const r of state.recurring) {
    if (!r.active) continue;
    const verb = r.type === 'income' ? 'In' : 'Pay';
    events.push(icsEvent({ uid: `rec-${r.id}`, date: r.nextDate, title: `${verb}: ${r.name} ${fmt(r.amount)}`, rule: monthEndSafe(ICS_RULES[r.freq], r.anchorDay || Number(r.nextDate.slice(8))), alarmDays: r.type === 'income' ? 0 : 1, stamp }));
  }
  for (const a of state.accounts) {
    if (a.archived || !a.dueDay || !['credit', 'paylater'].includes(a.type)) continue;
    const [y, m] = today.split('-').map(Number);
    const day = Math.min(a.dueDay, new Date(Date.UTC(y, m, 0)).getUTCDate());
    const date = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    events.push(icsEvent({ uid: `due-${a.id}`, date, title: `${a.name} payment due`, rule: monthEndSafe('FREQ=MONTHLY', a.dueDay), alarmDays: 3, stamp }));
  }
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Duit//Money//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Duit', ...events.flat(), 'END:VCALENDAR'];
  return body.join('\r\n');
}
