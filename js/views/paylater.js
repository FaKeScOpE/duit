// Credit cards and pay later: what you owe, what is due next, and each purchase's instalments.
import { html } from '../ui/dom.js';
import { dueLabel, formatDate, formatRM } from '../money.js';
import { accountFigure, accountInfo, accountUsage, balances, byId, nextDueDay, paylaterSchedule, purchaseProgress } from '../model.js';
import { badge, meter, emptyState } from './common.js';
import { openAccountForm } from './accounts.js';

function limitLine(account, info) {
  if (!account.limit) return html`<button class="link" type="button" data-act="setup" data-id="${account.id}">Set limit and due day</button>`;
  return html`
    ${meter(info.usedPct, info.usedPct >= 90 ? 'over' : info.usedPct >= 70 ? 'warn' : 'ok')}
    <p class="sub">${formatRM(info.available)} of ${formatRM(account.limit)} available · ${info.usedPct}% used</p>`;
}

/** Card title with the account's chosen main figure on the right. */
function cardHead(ctx, account, info) {
  const fig = accountFigure(account, info, accountUsage(ctx.state, account.id, ctx.currentPeriod()));
  return html`
    <div class="card-head">
      <h2 class="with-badge">${badge(account.name, account.color)}${account.name}</h2>
      <span class="amt-stack"><span class="amt strong">${formatRM(fig.amount)}</span><small>${fig.caption}${fig.caption === 'owed' ? '' : ` · owe ${formatRM(info.owed)}`}</small></span>
    </div>`;
}

function paylaterCard(ctx, account, info) {
  const schedule = paylaterSchedule(ctx.state, account, ctx.today);
  const open = schedule.filter((r) => !r.done);
  const next = open[0];
  const nextTotal = next ? open.filter((r) => r.due === next.due).reduce((s, r) => s + r.remaining, 0) : 0;
  const purchases = [...new Set(open.map((r) => r.txId))].map((id) => ({ id, tx: id ? byId(ctx.state.transactions, id) : null, p: purchaseProgress(schedule, id) }));
  return html`
    <section class="card">
      ${cardHead(ctx, account, info)}
      ${limitLine(account, info)}
      ${next ? html`
        <div class="next-due${next.late ? ' late-bg' : ''}">
          <div><p class="label">Next payment</p><p class="mid">${formatRM(nextTotal)}</p><p class="sub ${next.late ? 'late' : ''}">${formatDate(next.due, { weekday: true })} · ${dueLabel(next.due, ctx.today)}</p></div>
          <button class="btn primary" type="button" data-act="pay" data-id="${account.id}" data-amount="${nextTotal}">Pay</button>
        </div>
        <h3>Purchases still being paid</h3>
        <div class="rows">${purchases.map(({ id, tx, p }) => html`
          <button class="row" type="button" ${id ? html`data-act="edit-tx" data-id="${id}"` : html`data-act="setup" data-id="${account.id}"`}>
            <span class="row-main">
              <span class="row-title">${tx ? tx.note || byId(ctx.state.categories, tx.categoryId)?.name || 'Purchase' : 'Balance from before'}</span>
              <span class="row-sub">${p.count > 1 ? `${p.paidCount} of ${p.count} paid · ` : ''}${p.next ? `next ${formatRM(p.next.remaining)} on ${formatDate(p.next.due)}` : ''}</span>
              ${p.count > 1 ? meter(Math.round((p.paidCount / p.count) * 100), 'ok') : ''}
            </span>
            <span class="amt">${formatRM(p.remaining)}</span>
          </button>`)}</div>
      ` : html`<p class="muted pad">All paid. New purchases on ${account.name} will show their instalments here.</p>`}
    </section>`;
}

function creditCard(ctx, account, info) {
  const due = account.dueDay ? nextDueDay(account, ctx.today) : null;
  return html`
    <section class="card">
      ${cardHead(ctx, account, info)}
      ${limitLine(account, info)}
      <div class="next-due">
        <div>
          <p class="label">${due ? `Due ${formatDate(due, { weekday: true })}` : 'Due day not set'}</p>
          <p class="sub">${info.owed ? 'Pay the full balance to avoid interest (about 15 to 18% a year on cards in Malaysia).' : 'Nothing owing right now.'}</p>
        </div>
        ${info.owed ? html`<button class="btn primary" type="button" data-act="pay" data-id="${account.id}" data-amount="${info.owed}">Pay</button>` : ''}
      </div>
    </section>`;
}

export function render(ctx) {
  const bal = balances(ctx.state);
  const accounts = ctx.state.accounts.filter((a) => (a.type === 'paylater' || a.type === 'credit') && (!a.archived || bal.get(a.id)));
  if (!accounts.length) return emptyState('No credit cards or pay later accounts yet.', { act: 'add-account', label: 'Add one' });
  return html`
    <p class="hint">Record a pay later purchase as <b>Money out</b> from that account and choose how many months. Paying the bill is a <b>Transfer</b> from your bank into it.</p>
    <div class="cols">
      ${accounts.map((a) => {
        const info = accountInfo(a, bal.get(a.id) || 0);
        return a.type === 'paylater' ? paylaterCard(ctx, a, info) : creditCard(ctx, a, info);
      })}
    </div>`;
}

export const on = {
  pay: (ctx, { id, amount }) => {
    const a = byId(ctx.state.accounts, id);
    ctx.openTx({ type: 'transfer', toAccountId: id, amount: Number(amount), note: `${a.name} payment` });
  },
  setup: (ctx, { id }) => openAccountForm(ctx, byId(ctx.state.accounts, id)),
  'add-account': (ctx) => openAccountForm(ctx, null),
};
