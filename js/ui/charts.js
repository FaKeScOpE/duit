// SVG charts drawn at their real pixel size, redrawn when their box changes size.
import { esc } from './dom.js';
import { formatCompact, formatRM } from '../money.js';

const observers = new Set();
const MIN_SCALE = 10000; // charts never scale below RM 100, so an empty month reads as flat, not as noise

/** Stop watching charts from the previous screen before drawing a new one. */
export function resetCharts() {
  observers.forEach((o) => o.disconnect());
  observers.clear();
}

function sized(el, paint) {
  const ro = new ResizeObserver(() => {
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (W > 0 && H > 0) el.innerHTML = paint(W, H);
  });
  ro.observe(el);
  observers.add(ro);
}

const niceMax = (v) => {
  if (v <= 0) return 100;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= v) * mag;
  return step;
};

const linePath = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');

/**
 * Running spend this period (solid, filled) against last period (thin) and an optional budget.
 * `upTo` is how many days of the current period have happened (null = whole period).
 */
export function spendCurve(el, { current, previous, upTo, budget, labels }) {
  sized(el, (W, H) => {
    const m = { l: 4, r: 74, t: 14, b: 26 };
    const days = current.length;
    const shown = upTo == null ? current : current.slice(0, upTo);
    const prev = previous.slice(0, days);
    const max = niceMax(Math.max(MIN_SCALE, ...shown, ...prev, budget || 0) * 1.05);
    const x = (i) => m.l + (days > 1 ? i / (days - 1) : 0) * (W - m.l - m.r);
    const y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
    const base = y(0);
    const cur = shown.map((v, i) => [x(i), y(v)]);
    const parts = [];
    for (const f of [0.5, 1]) {
      parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(max * f)}" y2="${y(max * f)}" class="grid"/>`);
      parts.push(`<text x="${W - m.r + 8}" y="${y(max * f) + 4}" class="tick">${esc(formatCompact(max * f))}</text>`);
    }
    parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${base}" y2="${base}" class="axis"/>`);
    if (prev.length > 1) parts.push(`<path d="${linePath(prev.map((v, i) => [x(i), y(v)]))}" class="prev"/>`);
    if (budget) {
      parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(budget)}" y2="${y(budget)}" class="budget"/>`);
      parts.push(`<text x="${W - m.r + 8}" y="${y(budget) + 4}" class="tick strong">Budget</text>`);
    }
    if (cur.length) {
      const area = `${linePath(cur)}L${cur[cur.length - 1][0].toFixed(1)},${base}L${cur[0][0].toFixed(1)},${base}Z`;
      parts.push(`<path d="${area}" class="area"/><path d="${linePath(cur)}" class="cur"/>`);
      const [lx, ly] = cur[cur.length - 1];
      parts.push(`<circle cx="${lx}" cy="${ly}" r="4.5" class="dot"/>`);
    }
    labels.forEach(([i, text], k) => {
      const anchor = k === 0 ? 'start' : k === labels.length - 1 ? 'end' : 'middle';
      parts.push(`<text x="${x(i)}" y="${H - 6}" text-anchor="${anchor}" class="tick">${esc(text)}</text>`);
    });
    return `<svg width="${W}" height="${H}" role="img" aria-label="Spending this period compared with last period">${parts.join('')}</svg>`;
  });
}

/** Money in and out per period as paired columns, with the net written under each pair. */
export function inOutColumns(el, rows) {
  sized(el, (W, H) => {
    const m = { l: 4, r: 4, t: 22, b: 44 };
    const max = niceMax(Math.max(MIN_SCALE, ...rows.flatMap((r) => [r.income, r.expense])));
    const slot = (W - m.l - m.r) / rows.length;
    const bw = Math.max(6, Math.min(26, slot * 0.3));
    const y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
    const parts = [`<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`];
    parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(max)}" y2="${y(max)}" class="grid"/>`);
    parts.push(`<text x="${m.l}" y="${y(max) - 6}" class="tick">${esc(formatCompact(max))}</text>`);
    rows.forEach((r, i) => {
      const cx = m.l + slot * i + slot / 2;
      const last = i === rows.length - 1;
      parts.push(`<rect x="${cx - bw - 1.5}" y="${y(r.income)}" width="${bw}" height="${Math.max(0, y(0) - y(r.income))}" rx="2" class="bar-in${last ? '' : ' faded'}"/>`);
      parts.push(`<rect x="${cx + 1.5}" y="${y(r.expense)}" width="${bw}" height="${Math.max(0, y(0) - y(r.expense))}" rx="2" class="bar-out${last ? '' : ' faded'}"/>`);
      parts.push(`<text x="${cx}" y="${H - 24}" text-anchor="middle" class="tick${last ? ' strong' : ''}">${esc(r.label)}</text>`);
      if (slot > 44) parts.push(`<text x="${cx}" y="${H - 6}" text-anchor="middle" class="tick ${r.net < 0 ? 'neg' : 'pos'}">${esc((r.net < 0 ? '−' : '+') + formatCompact(Math.abs(r.net)))}</text>`);
    });
    return `<svg width="${W}" height="${H}" role="img" aria-label="Money in and out by month">${parts.join('')}</svg>`;
  });
}

/** A simple line with its last value labelled, for net worth over time. */
export function valueLine(el, rows) {
  sized(el, (W, H) => {
    const m = { l: 4, r: 4, t: 30, b: 26 };
    const vals = rows.map((r) => r.value);
    const lo = Math.min(0, ...vals);
    const hi = Math.max(1, ...vals);
    const span = hi - lo || 1;
    const x = (i) => m.l + (rows.length > 1 ? i / (rows.length - 1) : 0.5) * (W - m.l - m.r - 8) + 4;
    const y = (v) => m.t + (1 - (v - lo) / span) * (H - m.t - m.b);
    const pts = rows.map((r, i) => [x(i), y(r.value)]);
    const parts = [];
    if (lo < 0) parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" class="axis"/>`);
    parts.push(`<path d="${linePath(pts)}" class="cur"/>`);
    pts.forEach(([px, py], i) => parts.push(`<circle cx="${px}" cy="${py}" r="${i === pts.length - 1 ? 4.5 : 3}" class="${i === pts.length - 1 ? 'dot' : 'dot small'}"/>`));
    const [lx, ly] = pts[pts.length - 1];
    parts.push(`<text x="${lx}" y="${ly - 12}" text-anchor="end" class="tick strong">${esc(formatRM(vals[vals.length - 1]))}</text>`);
    rows.forEach((r, i) => parts.push(`<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}" class="tick">${esc(r.label)}</text>`));
    return `<svg width="${W}" height="${H}" role="img" aria-label="Net worth by month">${parts.join('')}</svg>`;
  });
}
