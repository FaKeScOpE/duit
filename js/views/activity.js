// Activity: every entry, searchable and filtered, grouped by day.
import { html, mount, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatRM, relativeDay } from '../money.js';
import { filterTransactions, savingsCategoryIds } from '../model.js';
import { activeAccounts, chips, emptyState, periodNav, txRow } from './common.js';

const PAGE = 150;
const TYPE_FILTERS = [
  { value: '', label: 'All' },
  { value: 'expense', label: 'Money out' },
  { value: 'income', label: 'Money in' },
  { value: 'transfer', label: 'Transfers' },
];

export const initialUi = () => ({ q: '', type: '', accountId: '', categoryId: '', offset: 0, allTime: false, limit: PAGE });

function range(ctx) {
  const ui = ctx.ui.activity;
  if (ui.allTime) return { start: '', end: '' };
  const p = ctx.periodAt(ui.offset);
  return { start: p.start, end: p.end };
}

function listMarkup(ctx) {
  const ui = ctx.ui.activity;
  const txs = filterTransactions(ctx.state, { ...ui, ...range(ctx) });
  let income = 0;
  let expense = 0;
  const savingIds = savingsCategoryIds(ctx.state); // money put aside is saved, not spent (same as Home)
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    if (t.type === 'expense' && !savingIds.has(t.categoryId)) expense += t.amount;
    expense += t.fee || 0;
  }
  if (!txs.length) {
    const filtered = ui.q || ui.type || ui.accountId || ui.categoryId;
    return emptyState(filtered ? 'Nothing matches these filters.' : 'No entries in this period.', filtered ? { act: 'clear', label: 'Clear filters' } : null);
  }
  const groups = [];
  for (const t of txs.slice(0, ui.limit)) {
    const last = groups[groups.length - 1];
    if (last && last.date === t.date) last.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }
  const dayNet = (items) => items.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0) - (t.fee || 0), 0);
  return html`
    <dl class="totals">
      <div><dt>Money in</dt><dd class="pos">${formatRM(income)}</dd></div>
      <div><dt>Money out</dt><dd>${formatRM(expense)}</dd></div>
      <div><dt>Entries</dt><dd>${txs.length}</dd></div>
    </dl>
    ${groups.map((g) => html`
      <section class="day">
        <h3><span>${relativeDay(g.date, ctx.today)}</span><span class="amt">${formatRM(dayNet(g.items), { sign: true })}</span></h3>
        <div class="rows">${g.items.map((t) => txRow(ctx.state, t))}</div>
      </section>`)}
    ${txs.length > ui.limit ? html`<button class="btn wide" type="button" data-act="more">Show more (${txs.length - ui.limit} left)</button>` : ''}`;
}

export function render(ctx) {
  const ui = ctx.ui.activity;
  const period = ctx.periodAt(ui.offset);
  const cats = ctx.state.categories.filter((c) => !c.archived || ui.categoryId === c.id);
  return html`
    <header class="top"><h1>Activity</h1></header>
    <div class="search">${icon('search', 20)}<input type="search" id="activity-q" placeholder="Search notes, categories, amounts" value="${ui.q}" aria-label="Search"></div>
    ${chips('type', TYPE_FILTERS, ui.type, { wrap: false })}
    <div class="filters">
      <select id="activity-account" aria-label="Account">
        <option value="">All accounts</option>
        ${activeAccounts(ctx.state).map((a) => html`<option value="${a.id}"${a.id === ui.accountId ? raw(' selected') : ''}>${a.name}</option>`)}
      </select>
      <select id="activity-category" aria-label="Category">
        <option value="">All categories</option>
        ${cats.map((c) => html`<option value="${c.id}"${c.id === ui.categoryId ? raw(' selected') : ''}>${c.name}</option>`)}
      </select>
    </div>
    <div class="period-row">
      ${ui.allTime ? html`<span class="period-label">All time</span>` : periodNav(period, ui.offset, 'act')}
      <button class="link" type="button" data-act="all-time">${ui.allTime ? 'By month' : 'All time'}</button>
    </div>
    <div id="activity-list">${listMarkup(ctx)}</div>`;
}

export function after(root, ctx) {
  const ui = ctx.ui.activity;
  const list = root.querySelector('#activity-list');
  root.querySelector('#activity-q').addEventListener('input', (e) => {
    ui.q = e.target.value;
    ui.limit = PAGE;
    mount(list, listMarkup(ctx));
  });
  root.querySelector('#activity-account').addEventListener('change', (e) => { ui.accountId = e.target.value; ctx.render(); });
  root.querySelector('#activity-category').addEventListener('change', (e) => { ui.categoryId = e.target.value; ctx.render(); });
}

export const on = {
  pick: (ctx, { field, value }) => { ctx.ui.activity[field] = value; ctx.render(); },
  'act-prev': (ctx) => { ctx.ui.activity.offset -= 1; ctx.render(); },
  'act-next': (ctx) => { ctx.ui.activity.offset = Math.min(0, ctx.ui.activity.offset + 1); ctx.render(); },
  'all-time': (ctx) => { ctx.ui.activity.allTime = !ctx.ui.activity.allTime; ctx.render(); },
  more: (ctx) => { ctx.ui.activity.limit += PAGE; ctx.render(); },
  clear: (ctx) => { Object.assign(ctx.ui.activity, { q: '', type: '', accountId: '', categoryId: '' }); ctx.render(); },
};
