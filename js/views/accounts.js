// Account detail and the add / edit account form.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { ACCOUNT_TYPES, DISPLAY_MODES, PALETTE } from '../defaults.js';
import { addMonths, dueLabel, formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { accountFigure, accountInfo, accountUsage, balances, byId, isLiability, newestFirst, openingForCurrent, paylaterSchedule } from '../model.js';
import { removeAccount, saveAccount } from '../actions.js';
import * as store from '../store.js';
import { badge, chips, formError, moneyField, selectField, textField, txRow } from './common.js';

const DETAIL_TX_COUNT = 12;

function scheduleList(ctx, account) {
  const rows = paylaterSchedule(ctx.state, account, ctx.today).filter((r) => !r.done);
  if (!rows.length) return html`<p class="muted">Nothing left to pay.</p>`;
  return html`<div class="rows">${rows.map((r) => html`
    <div class="row static">
      <span class="row-main">
        <span class="row-title">${r.label || 'Purchase'}${r.of > 1 ? ` · ${r.n} of ${r.of}` : ''}</span>
        <span class="row-sub"><span class="${r.late ? 'late' : ''}">${formatDate(r.due, { year: true })} · ${dueLabel(r.due, ctx.today)}</span>${r.paid ? ` · ${formatRM(r.paid)} paid` : ''}</span>
      </span>
      <span class="amt">${formatRM(r.remaining)}</span>
    </div>`)}</div>`;
}

/** Owed, available, used and limit side by side, so every figure stays visible whichever is the headline. */
function liabilityFacts(ctx, account, info) {
  const period = ctx.currentPeriod();
  const used = accountUsage(ctx.state, account.id, period);
  return html`
    <dl class="totals">
      <div><dt>Owed now</dt><dd>${formatRM(info.owed)}</dd></div>
      ${account.limit ? html`<div><dt>Available</dt><dd class="${info.available < 0 ? 'neg' : ''}">${formatRM(info.available)}</dd></div>` : ''}
      <div><dt>Used in ${period.short}</dt><dd>${formatRM(used)}</dd></div>
      ${account.limit ? html`<div><dt>Limit</dt><dd>${formatRM(account.limit)}</dd></div>` : ''}
    </dl>`;
}

/** Account overview: its main figure, the others, and its latest entries. */
export function openAccountSheet(ctx, account) {
  if (!account) return;
  openSheet({
    title: account.name,
    render: () => {
      const live = byId(ctx.state.accounts, account.id) || account;
      const info = accountInfo(live, balances(ctx.state).get(live.id) || 0);
      const liability = isLiability(live);
      const fig = accountFigure(live, info, accountUsage(ctx.state, live.id, ctx.currentPeriod()));
      const txs = ctx.state.transactions.filter((t) => t.accountId === live.id || t.toAccountId === live.id).sort(newestFirst).slice(0, DETAIL_TX_COUNT);
      return html`
        <div class="acct-head">
          ${badge(live.name, live.color, 'lg')}
          <div>
            <p class="label">${liability ? fig.caption.charAt(0).toUpperCase() + fig.caption.slice(1) : 'Balance'} · ${ACCOUNT_TYPES[live.type].label}</p>
            <p class="big">${formatRM(fig.amount)}</p>
          </div>
        </div>
        ${liability ? liabilityFacts(ctx, live, info) : ''}
        <div class="row-btns multi">
          <button class="btn" type="button" data-act="add">Add entry</button>
          ${liability ? html`<button class="btn primary" type="button" data-act="pay">Make a payment</button>` : html`<button class="btn" type="button" data-act="move">Move money</button>`}
          <button class="btn ghost" type="button" data-act="edit">Edit</button>
        </div>
        ${live.type === 'paylater' ? html`<h3>Still to pay</h3>${scheduleList(ctx, live)}` : ''}
        <h3>Latest entries</h3>
        ${txs.length ? html`<div class="rows">${txs.map((t) => txRow(ctx.state, t))}</div>` : html`<p class="muted">No entries yet.</p>`}`;
    },
    on: {
      add: (api) => { api.close(); ctx.openTx({ accountId: account.id, type: 'expense' }); },
      pay: (api) => {
        api.close();
        const owed = accountInfo(account, balances(ctx.state).get(account.id) || 0).owed;
        ctx.openTx({ type: 'transfer', toAccountId: account.id, amount: owed || undefined, note: `${account.name} payment` });
      },
      move: (api) => { api.close(); ctx.openTx({ type: 'transfer', accountId: account.id }); },
      edit: (api) => { api.close(); openAccountForm(ctx, byId(ctx.state.accounts, account.id)); },
      'edit-tx': (api, { id }) => { api.close(); ctx.viewTx(id); },
    },
  });
}

// ---------- add / edit ----------

/** The value shown in the "right now" field for a given mode. */
function nowValue(account, info, mode) {
  if (!account) return '';
  const v = !isLiability(account) ? info.balance : mode === 'available' ? info.available : info.owed;
  return v ? senToInput(v) : '';
}

function initialDraft(ctx, account) {
  if (!account) {
    return { name: '', type: 'bank', color: PALETTE[0], limitText: '', dueDay: '0', display: 'owed', openingDue: '', startMode: 'owed', nowText: '', nowTouched: false, bills: [] };
  }
  // A single "current bill" from before becomes the first row of the bill list.
  const legacy = !account.openingBills?.length && account.openingDue && account.opening < 0 ? [{ due: account.openingDue, amount: -account.opening }] : [];
  const info = accountInfo(account, balances(ctx.state).get(account.id) || 0);
  const startMode = account.display === 'available' && account.limit ? 'available' : 'owed';
  return {
    name: account.name, type: account.type, color: account.color,
    limitText: account.limit ? senToInput(account.limit) : '',
    dueDay: String(account.dueDay || 0),
    display: account.display || 'owed',
    openingDue: account.openingDue || '',
    startMode,
    nowText: nowValue(account, info, startMode),
    nowTouched: false,
    bills: (account.openingBills?.length ? account.openingBills : legacy).map((b) => ({ due: b.due, amt: senToInput(b.amount) })),
  };
}

/** Bill rows with whatever was typed into them. */
function currentBills(d) {
  return d.bills.map((b, i) => ({ due: d[`billDue-${i}`] ?? b.due, amt: d[`billAmt-${i}`] ?? b.amt }));
}

const billTotalText = (total) => `Total owed from these: ${formatRM(total)}`;

/** Earlier pay later bills: one row per month (e.g. Jan, Feb, Mar). */
function billsEditor(d) {
  const bills = currentBills(d);
  const total = bills.reduce((s, b) => s + (parseAmount(b.amt) || 0), 0);
  return html`
    <div class="field">
      <span>Bills you already have</span>
      ${bills.length ? html`<div class="bill-list">${bills.map((b, i) => html`
        <div class="bill-row">
          <input type="date" name="billDue-${i}" value="${b.due}" aria-label="Bill ${i + 1} due date">
          <label class="money-mini"><span>RM</span><input type="text" inputmode="decimal" name="billAmt-${i}" value="${b.amt}" placeholder="0.00" aria-label="Bill ${i + 1} amount"></label>
          <button class="icon-btn" type="button" data-act="remove-bill" data-i="${i}" aria-label="Remove bill ${i + 1}">×</button>
        </div>`)}</div>
        <p class="hint strong" id="bill-total">${billTotalText(total)}</p>` : ''}
      <button class="btn ghost" type="button" data-act="add-bill">+ Add ${bills.length ? 'another month' : 'a bill (e.g. January)'}</button>
      <p class="hint">Enter each month shown in the app as due, like Jan, Feb, Mar. Payments you record clear the oldest first. Things you buy from now on are added with "Add entry", where you choose how many months to split.</p>
    </div>`;
}

function renderForm(account, d) {
  const liability = ACCOUNT_TYPES[d.type].liability;
  const nowLabel = !liability ? 'Balance right now' : d.startMode === 'available' ? 'Available to spend right now' : 'Amount owed right now';
  return html`
    <form class="form" novalidate>
      ${textField({ name: 'name', label: 'Name', value: d.name, placeholder: 'e.g. CIMB, GrabPay, Boost' })}
      <div class="field"><span>Type</span>${chips('type', Object.entries(ACCOUNT_TYPES).map(([value, t]) => ({ value, label: t.label })), d.type)}</div>
      ${liability ? html`
        ${moneyField({ name: 'limitText', label: 'Credit or spending limit', value: d.limitText, hint: 'When your limit goes up, change it here. What you owe stays the same.' })}
        <div class="field"><span>Show on Home as</span>${chips('display', Object.entries(DISPLAY_MODES).map(([value, label]) => ({ value, label })), d.display)}</div>
        ${selectField({ name: 'dueDay', label: 'Payment due day', value: d.dueDay, options: [{ value: '0', label: 'Not set' }, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))] })}
      ` : ''}
      ${d.type === 'paylater' ? billsEditor(d) : ''}
      ${d.type === 'paylater' && d.bills.length ? '' : html`
        ${liability ? html`<div class="field"><span>${d.type === 'paylater' ? 'Or enter one total' : 'Enter right now as'}</span>${chips('startMode', [{ value: 'owed', label: 'What I owe' }, { value: 'available', label: 'What is available' }], d.startMode)}</div>` : ''}
        ${moneyField({ name: 'nowText', label: nowLabel, value: d.nowText, hint: account ? 'Entries you already recorded are kept. Only the starting point moves to match.' : 'Entries you add later update this automatically.' })}
      `}
      <div class="field"><span>Colour</span><div class="swatches">${PALETTE.map((c) => html`<button type="button" class="swatch${c === d.color ? ' on' : ''}" style="--c:${c}" data-act="pick" data-field="color" data-value="${c}" aria-label="Colour ${c}"></button>`)}</div></div>
      ${formError()}
      <div class="row-btns">
        ${account && !account.archived ? html`<button class="btn ghost danger-text" type="button" data-act="remove">Remove</button>` : ''}
        ${account?.archived ? html`<button class="btn ghost" type="button" data-act="restore">Restore</button>` : ''}
        <button class="btn primary grow" type="button" data-act="save">Save</button>
      </div>
    </form>`;
}

/** Work out the starting balance from the "right now" field. Returns { opening } or { error }. */
function openingFrom(ctx, account, d, limit) {
  const liability = ACCOUNT_TYPES[d.type].liability;
  if (account && !d.nowTouched && account.type === d.type) return { opening: account.opening || 0 };
  const now = d.nowText ? parseAmount(d.nowText) : 0;
  if (now == null) return { error: 'Check the amount: use numbers like 1500 or 1500.00' };
  let target = now;
  if (liability && d.startMode === 'available') {
    if (!limit) return { error: 'Enter the limit first, so the app can work out what you owe.' };
    if (now > limit) return { error: 'Available can not be more than the limit.' };
    target = -(limit - now);
  } else if (liability) target = -now;
  return { opening: account ? openingForCurrent(ctx.state, account, target) : target };
}

/** Replace the bill rows, dropping the typed-in field copies so row numbers stay right. */
function withBills(d, bills) {
  const clean = Object.fromEntries(Object.entries(d).filter(([k]) => !/^bill(Due|Amt)-/.test(k)));
  return { ...clean, bills };
}

/** Add a new account (account = null) or edit one. */
export function openAccountForm(ctx, account = null) {
  let d = initialDraft(ctx, account);
  const sync = (el, patch = {}) => { d = { ...d, ...readFields(el), ...patch }; };

  openSheet({
    title: account ? 'Edit account' : 'New account',
    render: () => renderForm(account, d),
    after: (el) => {
      el.querySelector('form').addEventListener('input', (e) => {
        sync(el, e.target.name === 'nowText' ? { nowTouched: true } : {});
        const total = el.querySelector('#bill-total');
        if (total) total.textContent = billTotalText(currentBills(d).reduce((s, b) => s + (parseAmount(b.amt) || 0), 0));
      });
    },
    on: {
      'add-bill': (api) => {
        sync(api.el);
        const bills = currentBills(d);
        const last = bills[bills.length - 1]?.due;
        const day = Number(d.dueDay) || 0;
        const first = day ? addMonths(`${ctx.today.slice(0, 8)}01`, ctx.today.slice(8) > String(day).padStart(2, '0') ? 1 : 0, day) : ctx.today;
        d = withBills(d, [...bills, { due: last ? addMonths(last, 1, day || Number(last.slice(8))) : first, amt: '' }]);
        api.rerender();
      },
      'remove-bill': (api, { i }) => {
        sync(api.el);
        d = withBills(d, currentBills(d).filter((_, k) => k !== Number(i)));
        api.rerender();
      },
      pick: (api, { field, value }) => {
        sync(api.el, { [field]: value });
        if (field === 'startMode' && account) {
          const info = accountInfo(account, balances(ctx.state).get(account.id) || 0);
          d = { ...d, nowText: nowValue({ ...account, type: d.type }, info, value), nowTouched: false };
        }
        if (field === 'display' && value === 'available' && !d.nowTouched) d = { ...d, startMode: 'available', nowText: account ? nowValue(account, accountInfo(account, balances(ctx.state).get(account.id) || 0), 'available') : d.nowText };
        api.rerender();
      },
      save: (api) => {
        sync(api.el);
        const limit = d.limitText ? parseAmount(d.limitText) : 0;
        if (limit == null) return showError(api.el, 'Check the limit: use numbers like 2820');
        const bills = d.type === 'paylater' ? currentBills(d) : [];
        const openingBills = [];
        for (const b of bills) {
          const amount = parseAmount(b.amt);
          if (!amount) return showError(api.el, 'Enter an amount for each bill, or remove the empty one.');
          openingBills.push({ due: b.due, amount });
        }
        const start = openingBills.length ? { opening: 0 } : openingFrom(ctx, account, d, limit);
        if (start.error) return showError(api.el, start.error);
        const error = store.apply(saveAccount(ctx.state, {
          ...account, name: d.name, type: d.type, color: d.color, opening: start.opening, limit,
          dueDay: Number(d.dueDay) || 0, display: d.display, openingDue: openingBills.length ? '' : d.openingDue, openingBills, archived: account?.archived,
        }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify(account ? 'Account updated' : 'Account added');
      },
      restore: (api) => {
        store.apply(saveAccount(ctx.state, { ...account, archived: false }));
        api.close();
        ctx.notify('Account restored');
      },
      remove: async (api) => {
        const yes = await confirmSheet({ title: `Remove ${account.name}?`, message: 'If it has entries it is hidden instead, so your history stays correct.', confirm: 'Remove', danger: true });
        if (!yes) return;
        api.close();
        const result = removeAccount(ctx.state, account.id);
        ctx.commitWithUndo(result, result.archived ? `${account.name} hidden` : `${account.name} removed`);
      },
    },
  });
}
