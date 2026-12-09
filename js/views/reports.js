// Reports: where the money went this period, how it compares, and how net worth is moving.
import { html } from '../ui/dom.js';
import { inOutColumns, valueLine } from '../ui/charts.js';
import { daysBetween, formatDate, formatRM, periodDays } from '../money.js';
import { byId, periodSummary, taxReliefTotals, trend } from '../model.js';
import { TAX_RELIEFS } from '../defaults.js';
import { badge, periodNav, safeColor, txTitle } from './common.js';

const TREND_PERIODS = 6;

function headline(s) {
  if (!s.income && !s.expense) return 'No entries in this period yet';
  if (!s.income) return `You spent ${formatRM(s.expense)} with no income recorded`;
  if (s.net >= 0 && s.saved) return `You put aside ${formatRM(s.saved)} and kept ${formatRM(s.net)} more`;
  if (s.net >= 0) return `You kept ${formatRM(s.net)}, ${s.savingsRate}% of what came in`;
  return `You spent ${formatRM(-s.net)} more than came in`;
}

function barRows(ctx, rows, { total, colorOf, nameOf, prev = null }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return html`<div class="bars">${rows.map((r) => {
    const before = prev?.get(r.id) || 0;
    const change = prev && before ? Math.round(((r.amount - before) / before) * 100) : null;
    return html`
      <div class="bar-row">
        <span class="bar-name">${nameOf(r.id)}</span>
        <span class="bar-track"><span style="width:${Math.max(1.5, (r.amount / max) * 100)}%;--c:${safeColor(colorOf(r.id))}"></span></span>
        <span class="bar-val">${formatRM(r.amount)}<small>${total ? `${Math.round((r.amount / total) * 100)}%` : ''}${change == null ? '' : ` · ${change > 0 ? '▲' : change < 0 ? '▼' : ''}${Math.abs(change)}%`}</small></span>
      </div>`;
  })}</div>`;
}

export function render(ctx) {
  const offset = ctx.ui.reportOffset;
  const period = ctx.periodAt(offset);
  const s = periodSummary(ctx.state, period);
  const prevSummary = periodSummary(ctx.state, ctx.periodAt(offset - 1));
  const prevCats = new Map(prevSummary.byCategory.map((c) => [c.id, c.amount]));
  const daysCounted = offset === 0 ? daysBetween(period.start, ctx.today) + 1 : periodDays(period);
  const cat = (id) => byId(ctx.state.categories, id);
  const acc = (id) => byId(ctx.state.accounts, id);
  return html`
    <header class="top"><h1>Reports</h1></header>
    ${periodNav(period, offset, 'rep')}
    <h2 class="finding">${headline(s)}</h2>
    <dl class="totals four">
      <div><dt>Money in</dt><dd class="pos">${formatRM(s.income)}</dd></div>
      <div><dt>Money out</dt><dd>${formatRM(s.expense)}</dd></div>
      <div><dt>Per day</dt><dd>${formatRM(Math.round(s.expense / Math.max(1, daysCounted)))}</dd></div>
      <div><dt>vs last period</dt><dd class="${s.expense > prevSummary.expense ? 'neg' : 'pos'}">${prevSummary.expense ? `${s.expense > prevSummary.expense ? '+' : '−'}${formatRM(Math.abs(s.expense - prevSummary.expense))}` : 'n/a'}</dd></div>
    </dl>
    <div class="cols">
      <section class="card">
        <div class="card-head"><h2>In and out, last ${TREND_PERIODS} months</h2></div>
        <div class="fig bars-fig" id="rep-inout"></div>
        <p class="legend"><i class="sw in"></i>Money in <i class="sw out"></i>Money out · figure underneath is what you kept</p>
      </section>
      <section class="card">
        <div class="card-head"><h2>Net worth</h2></div>
        <div class="fig bars-fig" id="rep-nw"></div>
        <p class="legend">What you have minus what you owe, at the end of each month.</p>
      </section>
    </div>
    <div class="cols">
      <section class="card">
        <div class="card-head"><h2>Spending by category</h2></div>
        ${s.byCategory.length ? barRows(ctx, s.byCategory, { total: s.expense, prev: prevCats, nameOf: (id) => cat(id)?.name || 'Other', colorOf: (id) => cat(id)?.color }) : html`<p class="muted">No spending.</p>`}
        ${prevSummary.expense ? html`<p class="legend">Arrows compare with the period before.</p>` : ''}
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>Paid from</h2></div>
          ${s.byAccount.length ? barRows(ctx, s.byAccount, { total: s.expense, nameOf: (id) => acc(id)?.name || 'Deleted account', colorOf: (id) => acc(id)?.color }) : html`<p class="muted">No spending.</p>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>Paid by</h2></div>
          ${s.byMethod.length ? barRows(ctx, s.byMethod, { total: s.expense, nameOf: (id) => id, colorOf: () => '#1240e0' }) : html`<p class="muted">No spending.</p>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>Income</h2></div>
          ${s.incomeByCategory.length ? barRows(ctx, s.incomeByCategory, { total: s.income, nameOf: (id) => cat(id)?.name || 'Other', colorOf: (id) => cat(id)?.color }) : html`<p class="muted">No income recorded.</p>`}
        </section>
        ${s.saved ? html`
          <section class="card">
            <div class="card-head"><h2>Put aside for goals</h2><span class="amt strong pos">${formatRM(s.saved)}</span></div>
            <p class="hint">Money sent to savings is not counted as spending.</p>
          </section>` : ''}
        ${s.largest ? html`
          <section class="card">
            <div class="card-head"><h2>Biggest single spend</h2></div>
            <div class="row static">${badge(cat(s.largest.categoryId)?.name, cat(s.largest.categoryId)?.color)}<span class="row-main"><span class="row-title">${txTitle(ctx.state, s.largest)}</span><span class="row-sub">${formatDate(s.largest.date, { weekday: true })}</span></span><span class="amt">${formatRM(s.largest.amount)}</span></div>
          </section>` : ''}
      </div>
    </div>
    ${taxCard(ctx, Number(period.end.slice(0, 4)))}`;
}

/** Spending tagged as tax relief this year, against the usual caps. */
function taxCard(ctx, year) {
  const rows = taxReliefTotals(ctx.state, year, TAX_RELIEFS);
  return html`
    <section class="card">
      <div class="card-head"><h2>Tax relief ${year}</h2>${rows.length ? html`<span class="amt strong">${formatRM(rows.reduce((t, r) => t + Math.min(r.amount, r.cap || r.amount), 0))}</span>` : ''}</div>
      ${rows.length ? html`<div class="rows">${rows.map((r) => html`
        <div class="row static">
          <span class="row-main">
            <span class="row-title">${r.label}</span>
            <span class="row-sub">${r.count} ${r.count === 1 ? 'entry' : 'entries'} · ${r.withReceipt === r.count ? 'all with receipts' : html`<span class="late">${r.count - r.withReceipt} without receipt</span>`}${r.cap ? ` · limit ${formatRM(r.cap)}` : ''}</span>
          </span>
          <span class="amt ${r.cap && r.amount > r.cap ? 'neg' : ''}">${formatRM(r.amount)}</span>
        </div>`)}</div>
        <p class="hint">Limits are the usual yearly caps; check hasil.gov.my before filing. LHDN can ask for receipts for 7 years.</p>`
        : html`<p class="muted">Tag spending like books, gadgets, medical check-ups or insurance as tax relief when you add it, and it adds up here for e-Filing.</p>`}
    </section>`;
}

export function after(root, ctx) {
  const rows = trend(ctx.state, ctx.periodAt(ctx.ui.reportOffset), TREND_PERIODS);
  inOutColumns(root.querySelector('#rep-inout'), rows.map((r) => ({ label: r.period.short, income: r.income, expense: r.expense, net: r.net })));
  valueLine(root.querySelector('#rep-nw'), rows.map((r) => ({ label: r.period.short, value: r.netWorth })));
}

export const on = {
  'rep-prev': (ctx) => { ctx.ui.reportOffset -= 1; ctx.render(); },
  'rep-next': (ctx) => { ctx.ui.reportOffset = Math.min(0, ctx.ui.reportOffset + 1); ctx.render(); },
};
