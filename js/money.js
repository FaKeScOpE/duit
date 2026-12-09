// Money, id and date helpers. Pure functions only.
// Amounts are stored as integer sen (RM 1.00 = 100) so sums never drift.

const NUMBER = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COMPACT = new Intl.NumberFormat('en-MY', { notation: 'compact', maximumFractionDigits: 1 });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SEN = 100_000_000_00; // RM 100 million: anything above is a typo

/** Parse "1,234.5" or "RM 12" into integer sen. Returns null when invalid. */
export function parseAmount(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input * 100) : null;
  }
  if (typeof input !== 'string') return null;
  const s = input.replace(/rm/gi, '').replace(/[,\s]/g, '');
  if (s === '' || s === '.' || !/^\d*(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const sen = Number(whole || 0) * 100 + Number((frac + '00').slice(0, 2));
  return sen <= MAX_SEN ? sen : null;
}

/** 123456 -> "RM 1,234.56". */
export function formatRM(sen, { sign = false, bare = false } = {}) {
  const value = Number(sen) || 0;
  const abs = NUMBER.format(Math.abs(value) / 100);
  const prefix = value < 0 ? '−' : sign && value > 0 ? '+' : '';
  return bare ? `${prefix}${abs}` : `${prefix}RM ${abs}`;
}

/** Short form for chart axes: 1234500 -> "12.3K". */
export function formatCompact(sen) {
  return COMPACT.format((Number(sen) || 0) / 100);
}

/** Sen value back into an editable string: 1250 -> "12.50". */
export function senToInput(sen) {
  return sen == null ? '' : (sen / 100).toFixed(2);
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------- dates (always local "YYYY-MM-DD" strings, never toISOString) ----------

const pad = (n) => String(n).padStart(2, '0');

export function toDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(now = new Date()) {
  return toDateStr(now);
}

export function isDateStr(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  return toDateStr(parseDate(s)) === s;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

/** Add months keeping the anchor day where possible (31 Jan + 1 -> 28/29 Feb, + 2 -> 31 Mar). */
export function addMonths(s, n, anchorDay) {
  const d = parseDate(s);
  const day = anchorDay ?? d.getDate();
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  return toDateStr(new Date(y, m, Math.min(day, daysInMonth(y, m))));
}

export function daysBetween(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86_400_000);
}

export function formatDate(s, { weekday = false, year = false } = {}) {
  const d = parseDate(s);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const withYear = year ? `${base} ${d.getFullYear()}` : base;
  return weekday ? `${WEEKDAYS[d.getDay()]}, ${withYear}` : withYear;
}

/** "Today", "Yesterday", or "Mon, 7 Dec". */
export function relativeDay(s, today) {
  const diff = daysBetween(s, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff === -1) return 'Tomorrow';
  const sameYear = s.slice(0, 4) === today.slice(0, 4);
  return formatDate(s, { weekday: true, year: !sameYear });
}

/** "Due today", "In 3 days", "2 days late". */
export function dueLabel(s, today) {
  const diff = daysBetween(today, s);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff > 1) return `In ${diff} days`;
  return diff === -1 ? '1 day late' : `${-diff} days late`;
}

// ---------- budget periods (supports a payday start, e.g. the 25th) ----------

function clampedStart(y, m, startDay) {
  return toDateStr(new Date(y, m, Math.min(startDay, daysInMonth(y, m))));
}

/** The period that contains dateStr. startDay 1 = calendar month. */
export function periodOf(dateStr, startDay = 1) {
  const d = parseDate(dateStr);
  let y = d.getFullYear();
  let m = d.getMonth();
  let start = clampedStart(y, m, startDay);
  if (dateStr < start) {
    m -= 1;
    if (m < 0) { m = 11; y -= 1; }
    start = clampedStart(y, m, startDay);
  }
  const ny = m === 11 ? y + 1 : y;
  const nm = m === 11 ? 0 : m + 1;
  const end = addDays(clampedStart(ny, nm, startDay), -1);
  return { start, end, startDay, label: periodLabel(start, end, startDay), short: periodShort(start, startDay) };
}

export function shiftPeriod(period, n) {
  const d = parseDate(period.start);
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  return periodOf(clampedStart(y, m, period.startDay), period.startDay);
}

function periodLabel(start, end, startDay) {
  const s = parseDate(start);
  if (startDay === 1) return `${MONTHS_LONG[s.getMonth()]} ${s.getFullYear()}`;
  return `${formatDate(start)} – ${formatDate(end, { year: true })}`;
}

function periodShort(start, startDay) {
  const s = parseDate(start);
  // A payday period is named after the month most of it falls in.
  const named = startDay > 15 ? new Date(s.getFullYear(), s.getMonth() + 1, 1) : s;
  return MONTHS[named.getMonth()];
}

export function periodDays(period) {
  return daysBetween(period.start, period.end) + 1;
}
