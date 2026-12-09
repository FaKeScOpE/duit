// Account detail and the add / edit account form.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { ACCOUNT_TYPES, PALETTE } from '../defaults.js';
import { dueLabel, formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { accountInfo, balances, byId, isLiability, newestFirst, paylaterSchedule } from '../model.js';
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

/** Account overview: balance, what is owed and its latest entries. */
export function openAccountSheet(ctx, account) {
  if (!account) return;
  openSheet({
    title: account.name,
    render: () => {
      const live = byId(ctx.state.accounts, account.id) || account;
      const info = accountInfo(live, balances(ctx.state).get(live.id) || 0);
      const liability = isLiability(live);
      const txs = ctx.state.transactions.filter((t) => t.accountId === live.id || t.toAccountId === live.id).sort(newestFirst).slice(0, DETAIL_TX_COUNT);
      return html`
        <div class="acct-head">
          ${badge(live.name, live.color, 'lg')}
          <div>
            <p class="label">${liability ? 'You owe' : 'Balance'} · ${ACCOUNT_TYPES[live.type].label}</p>
            <p class="big">${formatRM(liability ? info.owed : info.balance)}</p>
            ${liability && live.limit ? html`<p class="sub">${formatRM(info.available)} of ${formatRM(live.limit)} limit available</p>` : ''}
          </div>
        </div>
        <div class="row-btns">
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
      'edit-tx': (api, { id }) => { api.close(); ctx.editTx(id); },
    },
  });
}

/** Add a new account (account = null) or edit one. */
export function openAccountForm(ctx, account = null) {
  let draft = account
    ? { ...account, openingText: senToInput(Math.abs(account.opening)), limitText: account.limit ? senToInput(account.limit) : '' }
    : { name: '', type: 'bank', color: PALETTE[0], openingText: '', limitText: '', dueDay: 0 };

  openSheet({
    title: account ? 'Edit account' : 'New account',
    render: () => {
      const liability = ACCOUNT_TYPES[draft.type].liability;
      return html`
        <form class="form" novalidate>
          ${textField({ name: 'name', label: 'Name', value: draft.name, placeholder: 'e.g. CIMB, GrabPay, Boost' })}
          <div class="field"><span>Type</span>${chips('type', Object.entries(ACCOUNT_TYPES).map(([value, t]) => ({ value, label: t.label })), draft.type)}</div>
          <div class="field"><span>Colour</span><div class="swatches">${PALETTE.map((c) => html`<button type="button" class="swatch${c === draft.color ? ' on' : ''}" style="--c:${c}" data-act="pick" data-field="color" data-value="${c}" aria-label="Colour ${c}"></button>`)}</div></div>
          ${moneyField({ name: 'openingText', label: liability ? 'Amount owed before you started tracking' : 'Balance before you started tracking', value: draft.openingText, hint: 'Entries you add later adjust this automatically.' })}
          ${liability ? html`
            <div class="two">
              ${moneyField({ name: 'limitText', label: 'Credit or spending limit', value: draft.limitText })}
              ${selectField({ name: 'dueDay', label: 'Payment due day', value: String(draft.dueDay || 0), options: [{ value: '0', label: 'Not set' }, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))] })}
            </div>` : ''}
          ${formError()}
          <div class="row-btns">
            ${account && !account.archived ? html`<button class="btn ghost danger-text" type="button" data-act="remove">Remove</button>` : ''}
            ${account?.archived ? html`<button class="btn ghost" type="button" data-act="restore">Restore</button>` : ''}
            <button class="btn primary grow" type="button" data-act="save">Save</button>
          </div>
        </form>`;
    },
    after: (el) => {
      el.querySelector('form').addEventListener('input', () => { draft = { ...draft, ...readFields(el) }; });
    },
    on: {
      pick: (api, { field, value }) => { draft = { ...draft, ...readFields(api.el), [field]: value }; api.rerender(); },
      save: (api) => {
        draft = { ...draft, ...readFields(api.el) };
        const opening = draft.openingText ? parseAmount(draft.openingText) : 0;
        const limit = draft.limitText ? parseAmount(draft.limitText) : 0;
        if (opening == null || limit == null) return showError(api.el, 'Check the amounts: use numbers like 1500 or 1500.00');
        const liability = ACCOUNT_TYPES[draft.type].liability;
        const error = store.apply(saveAccount(ctx.state, { ...account, name: draft.name, type: draft.type, color: draft.color, opening: liability ? -opening : opening, limit, dueDay: Number(draft.dueDay) || 0, archived: account?.archived }));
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
