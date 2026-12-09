// Home: this period's spending, what is due, every account, budgets and recent entries.
import { html } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { spendCurve } from '../ui/charts.js';
import { addDays, daysBetween, dueLabel, formatDate, formatRM, periodDays, shiftPeriod } from '../money.js';
import { accountFigure, accountInfo, accountUsage, balances, budgetStatus, byId, cumulativeSpend, isLiability, netWorth, newestFirst, periodSummary, upcoming } from '../model.js';
import { postRecurring } from '../actions.js';
import { FREQUENCIES } from '../defaults.js';
import { badge, emptyState, meter, txRow, accountName } from './common.js';
import { exportBackup, openOpeningSheet } from './settings.js';
import { openAccountSheet } from './accounts.js';
import { markDone } from './reminders.js';

const BACKUP_NUDGE_DAYS = 30;
const RECENT_COUNT = 6;

function hero(ctx, period, summary, isCurrent) {
  const elapsed = isCurrent ? daysBetween(period.start, ctx.today) + 1 : periodDays(period);
  const prev = cumulativeSpend(ctx.state, shiftPeriod(period, -1));
  const cur = cumulativeSpend(ctx.state, period);
  const atSamePoint = prev[Math.min(elapsed, prev.length) - 1] || 0;
  const diff = cur[elapsed - 1] - atSamePoint;
  const pace = !prev[prev.length - 1] ? 'No spending recorded last period to compare with.'
    : diff === 0 ? 'Same as this point last period.'
      : `${formatRM(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than this point last period.`;
  return html`
    <section class="hero">
      <div class="hero-figs">
        <div>
          <p class="label">Spent ${isCurrent ? 'so far' : ''} in ${period.label}</p>
          <p class="big">${formatRM(summary.expense)}</p>
          <p class="sub">${pace}</p>
        </div>
        <dl class="mini-figs">
          <div><dt>Money in</dt><dd class="pos">${formatRM(summary.income)}</dd></div>
          ${summary.saved ? html`<div><dt>Saved</dt><dd class="pos">${formatRM(summary.saved)}</dd></div>` : ''}
          <div><dt>${summary.net >= 0 ? 'Kept' : summary.saved ? 'More out than in' : 'Overspent'}</dt><dd class="${summary.net < 0 ? 'neg' : ''}">${formatRM(Math.abs(summary.net))}</dd></div>
        </dl>
      </div>
      <div class="fig curve" id="home-curve"></div>
      <p class="legend"><i class="sw cur"></i>This period <i class="sw prev"></i>Last period${ctx.state.budgets.some((b) => !b.categoryId) ? html` <i class="sw budget"></i>Budget` : ''}</p>
    </section>`;
}

function dueRow(ctx, item) {
  const late = item.date < ctx.today;
  const when = html`<span class="${late ? 'late' : ''}">${dueLabel(item.date, ctx.today)}</span>`;
  if (item.kind === 'recurring') {
    const r = byId(ctx.state.recurring, item.id);
    return html`
      <div class="row static">
        ${badge(r.name, ctx.state.categories.find((c) => c.id === r.categoryId)?.color)}
        <span class="row-main"><span class="row-title">${r.name}</span><span class="row-sub">${when} · ${FREQUENCIES[r.freq]}</span></span>
        <span class="row-end"><span class="amt ${r.type === 'income' ? 'pos' : ''}">${formatRM(r.amount)}</span><button class="btn small" type="button" data-act="post" data-id="${r.id}">Record</button></span>
      </div>`;
  }
  if (item.kind === 'reminder') {
    const r = byId(ctx.state.reminders, item.id);
    return html`
      <div class="row static">
        ${badge(r.name, '#0b7285')}
        <span class="row-main"><span class="row-title">${r.name}</span><span class="row-sub">${when} · ${formatDate(r.date, { year: true })}${r.note ? ` · ${r.note}` : ''}</span></span>
        <span class="row-end"><button class="btn small" type="button" data-act="reminder-done" data-id="${r.id}">Done</button></span>
      </div>`;
  }
  if (item.kind === 'debt') {
    const d = byId(ctx.state.debts, item.id);
    return html`
      <div class="row static">
        ${badge(d.person, '#7048e8')}
        <span class="row-main"><span class="row-title">${d.direction === 'lent' ? `${d.person} pays you back` : `Pay back ${d.person}`}</span><span class="row-sub">${when}</span></span>
        <span class="row-end"><span class="amt">${formatRM(item.amount)}</span><button class="btn small" type="button" data-act="go" data-to="#/plan/debts">Open</button></span>
      </div>`;
  }
  const a = byId(ctx.state.accounts, item.accountId);
  const what = item.kind === 'card' ? 'Card bill, full balance' : item.count > 1 ? `${item.count} instalments` : item.label === 'Current bill' ? 'Current bill' : 'Instalment';
  return html`
    <div class="row static">
      ${badge(a.name, a.color)}
      <span class="row-main"><span class="row-title">${a.name}</span><span class="row-sub">${when} · ${what}</span></span>
      <span class="row-end"><span class="amt">${formatRM(item.amount)}</span><button class="btn small" type="button" data-act="pay" data-account="${a.id}" data-amount="${item.amount}">Pay</button></span>
    </div>`;
}

function accountsBlock(ctx) {
  const bal = balances(ctx.state);
  const visible = ctx.state.accounts.filter((a) => !a.archived || bal.get(a.id));
  const have = visible.filter((a) => !isLiability(a));
  const owe = visible.filter(isLiability);
  const nw = netWorth(ctx.state);
  const period = ctx.currentPeriod();
  const row = (a) => {
    const info = accountInfo(a, bal.get(a.id) || 0);
    const fig = accountFigure(a, info, accountUsage(ctx.state, a.id, period));
    const due = a.dueDay ? `due ${ordinal(a.dueDay)}` : '';
    // The sub line gives the figures the headline does not, so nothing important is hidden.
    const subParts = !isLiability(a) ? []
      : a.display === 'available' && a.limit ? [`owe ${formatRM(info.owed)}`, due]
        : a.display === 'used' ? [a.limit ? `${formatRM(info.available)} free` : '', due]
          : [a.limit ? `${formatRM(info.available)} free` : '', due];
    const sub = subParts.filter(Boolean).join(' · ');
    return html`
      <button class="row" type="button" data-act="account" data-id="${a.id}">
        ${badge(a.name, a.color)}
        <span class="row-main"><span class="row-title">${a.name}</span>${sub ? html`<span class="row-sub">${sub}</span>` : ''}${isLiability(a) && a.limit ? meter(info.usedPct, info.usedPct >= 90 ? 'over' : info.usedPct >= 70 ? 'warn' : 'ok') : ''}</span>
        <span class="amt-stack"><span class="amt ${fig.amount < 0 ? 'neg' : ''}">${formatRM(fig.amount)}</span>${fig.caption ? html`<small>${fig.caption}</small>` : ''}</span>
      </button>`;
  };
  return html`
    <section class="card">
      <div class="card-head"><h2>You have</h2><span class="amt strong">${formatRM(nw.assets)}</span></div>
      <div class="rows">${have.map(row)}</div>
      <div class="card-head sep"><h2>Cards and pay later</h2><span class="amt strong">${formatRM(nw.liabilities)} <span class="muted">owed</span></span></div>
      <div class="rows">${owe.map(row)}</div>
      <div class="total-line"><span>Net worth</span><span class="amt strong ${nw.net < 0 ? 'neg' : ''}">${formatRM(nw.net)}</span></div>
    </section>`;
}

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

function budgetsBlock(ctx, period) {
  const rows = budgetStatus(ctx.state, period, ctx.today).sort((a, b) => b.pct - a.pct).slice(0, 3);
  if (!rows.length) return '';
  const elapsedPct = Math.round(((daysBetween(period.start, ctx.today) + 1) / periodDays(period)) * 100);
  return html`
    <section class="card">
      <div class="card-head"><h2>Budgets</h2><button class="link" type="button" data-act="go" data-to="#/plan/budgets">All budgets</button></div>
      ${rows.map((r) => {
        const name = r.budget.categoryId ? byId(ctx.state.categories, r.budget.categoryId)?.name : 'All spending';
        return html`
          <div class="budget-line">
            <div class="budget-top"><span>${name}</span><span class="${r.status === 'over' ? 'neg' : ''}">${r.left >= 0 ? `${formatRM(r.left)} left` : `${formatRM(-r.left)} over`}</span></div>
            ${meter(r.pct, r.status, elapsedPct)}
          </div>`;
      })}
    </section>`;
}

function banners(ctx) {
  const s = ctx.state.settings;
  const out = [];
  if (s.sample) out.push(html`<div class="banner"><p>You are looking at sample data.</p><button class="btn small" type="button" data-act="go" data-to="#/settings">Clear it</button></div>`);
  if (!s.onboarded && !s.sample) {
    out.push(html`<div class="banner accent"><p><b>Start here.</b> Enter how much is in each account today, and what you owe on your cards and pay later.</p><button class="btn small primary" type="button" data-act="onboard">Set balances</button></div>`);
  }
  const days = s.lastBackupAt ? daysBetween(s.lastBackupAt.slice(0, 10), ctx.today) : Infinity;
  if (!s.sample && ctx.state.transactions.length >= 10 && days > BACKUP_NUDGE_DAYS) {
    out.push(html`<div class="banner"><p>${s.lastBackupAt ? `Last backup was ${days} days ago.` : 'You have not made a backup yet.'} Your data only lives on this phone.</p><button class="btn small" type="button" data-act="backup">Back up</button></div>`);
  }
  return out;
}

export function render(ctx) {
  const period = ctx.currentPeriod();
  const summary = periodSummary(ctx.state, period);
  const due = upcoming(ctx.state, ctx.today, 14);
  const recent = [...ctx.state.transactions].sort(newestFirst).slice(0, RECENT_COUNT);
  return html`
    <header class="top">
      <div><p class="eyebrow">${formatDate(ctx.today, { weekday: true, year: true })}</p><h1>Money</h1></div>
      <button class="icon-btn" type="button" data-act="go" data-to="#/settings" aria-label="Settings">${icon('gear')}</button>
    </header>
    ${banners(ctx)}
    ${hero(ctx, period, summary, true)}
    <section class="card">
      <div class="card-head"><h2>Due in the next 2 weeks</h2><button class="link" type="button" data-act="go" data-to="#/plan/bills">Bills</button></div>
      ${due.length ? html`<div class="rows">${due.map((d) => dueRow(ctx, d))}</div>` : html`<p class="muted pad">Nothing due. Add bills, card due days and pay later purchases to see them here.</p>`}
    </section>
    <div class="cols">
      ${accountsBlock(ctx)}
      <div class="stack">
        ${budgetsBlock(ctx, period)}
        <section class="card">
          <div class="card-head"><h2>Recent</h2><button class="link" type="button" data-act="go" data-to="#/activity">See all</button></div>
          ${recent.length ? html`<div class="rows">${recent.map((t) => txRow(ctx.state, t))}</div>` : emptyState('No entries yet. Tap + to record your first one.')}
        </section>
      </div>
    </div>`;
}

export function after(root, ctx) {
  const period = ctx.currentPeriod();
  const el = root.querySelector('#home-curve');
  const days = periodDays(period);
  const overall = ctx.state.budgets.find((b) => !b.categoryId);
  spendCurve(el, {
    current: cumulativeSpend(ctx.state, period),
    previous: cumulativeSpend(ctx.state, shiftPeriod(period, -1)),
    upTo: daysBetween(period.start, ctx.today) + 1,
    budget: overall?.limit,
    labels: [[0, formatDate(period.start)], [Math.floor((days - 1) / 2), formatDate(addDays(period.start, Math.floor((days - 1) / 2)))], [days - 1, formatDate(period.end)]],
  });
}

export const on = {
  onboard: (ctx) => openOpeningSheet(ctx),
  backup: (ctx) => exportBackup(ctx),
  account: (ctx, { id }) => openAccountSheet(ctx, byId(ctx.state.accounts, id)),
  pay: (ctx, { account, amount }) => ctx.openTx({ type: 'transfer', toAccountId: account, amount: Number(amount), note: `${accountName(ctx.state, account)} payment` }),
  'reminder-done': (ctx, { id }) => markDone(ctx, id),
  post: (ctx, { id }) => {
    const r = byId(ctx.state.recurring, id);
    ctx.commitWithUndo(postRecurring(ctx.state, id), `Recorded ${r?.name || 'bill'}`);
  },
};
