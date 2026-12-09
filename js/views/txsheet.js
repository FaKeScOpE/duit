// The add / edit sheet for money out, money in and transfers.
import { html, openSheet, showError, confirmSheet } from '../ui/dom.js';
import { DEFAULT_METHOD, METHODS, TAX_RELIEFS } from '../defaults.js';
import { addDays, formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { accountInfo, balances, byId, isLiability, nextBillDate, savingsCategoryIds, splitInstalments } from '../model.js';
import { addReceipt, receiptUrl } from '../receipts.js';
import { deleteTransaction, saveTransaction } from '../actions.js';
import * as store from '../store.js';
import { activeAccounts, activeCategories, chips, formError, moneyField, selectField, textField } from './common.js';

const TYPES = [
  { value: 'expense', label: 'Money out' },
  { value: 'income', label: 'Money in' },
  { value: 'transfer', label: 'Transfer' },
];
const COUNTS = [1, 2, 3, 6, 12];
const USAGE_WINDOW = 400; // recent entries used to order categories by how often you use them

function categoriesByUse(state, kind) {
  const uses = new Map();
  for (const t of state.transactions.slice(-USAGE_WINDOW)) uses.set(t.categoryId, (uses.get(t.categoryId) || 0) + 1);
  return activeCategories(state, kind)
    .map((c, i) => ({ c, i, n: uses.get(c.id) || 0 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.c);
}

function defaultAccount(state, type) {
  const accounts = activeAccounts(state);
  const remembered = store.uiPref(`lastAccount.${type}`, '');
  if (accounts.some((a) => a.id === remembered)) return remembered;
  // Transfers (reloads, card and pay later payments) usually come from a bank.
  const bank = type === 'transfer' ? accounts.find((a) => a.type === 'bank') : null;
  return (bank || accounts.find((a) => !isLiability(a)) || accounts[0])?.id || '';
}

function makeDraft(state, today, tx, prefill) {
  if (tx) {
    return {
      ...tx,
      amount: senToInput(tx.amount),
      fee: tx.fee ? senToInput(tx.fee) : '',
      count: tx.instalments?.count || 1,
      firstDue: tx.instalments?.firstDue || '',
      firstDueTouched: Boolean(tx.instalments),
      receipts: tx.receipts || [],
      goalId: tx.goalId || '',
      taxRelief: tx.taxRelief || '',
    };
  }
  const type = prefill.type || 'expense';
  const accountId = prefill.accountId || defaultAccount(state, type);
  const account = byId(state.accounts, accountId);
  return {
    type,
    amount: prefill.amount ? senToInput(prefill.amount) : '',
    fee: '',
    accountId,
    toAccountId: prefill.toAccountId || '',
    categoryId: prefill.categoryId || '',
    date: today,
    note: prefill.note || '',
    method: account ? DEFAULT_METHOD[account.type] : '',
    count: 1,
    firstDue: '',
    firstDueTouched: false,
    receipts: [],
    goalId: prefill.goalId || '',
    taxRelief: prefill.taxRelief || '',
  };
}

/** Money put aside is sent by transfer, not paid by card. */
function savingsMethod(state, d, patch = {}) {
  if (!('categoryId' in patch || 'accountId' in patch) && patch !== INITIAL) return d;
  const account = byId(state.accounts, d.accountId);
  if (!savingsCategoryIds(state).has(d.categoryId) || !account || account.type === 'cash') return d;
  return { ...d, method: 'Transfer' };
}
const INITIAL = {};

const isPaylaterBuy = (state, d) => d.type === 'expense' && byId(state.accounts, d.accountId)?.type === 'paylater';

function syncFirstDue(state, d) {
  if (d.firstDueTouched || !isPaylaterBuy(state, d)) return d;
  return { ...d, firstDue: nextBillDate(byId(state.accounts, d.accountId), d.date) };
}

function accountOptions(state, exclude = '') {
  return activeAccounts(state).filter((a) => a.id !== exclude).map((a) => ({ value: a.id, label: a.name, color: a.color }));
}

function instalmentPreview(d) {
  const amount = parseAmount(d.amount) || 0;
  const fee = parseAmount(d.fee || '0') || 0;
  if (!amount || !d.firstDue) return '';
  const parts = splitInstalments(amount + fee, d.count);
  if (d.count === 1) return `Pay ${formatRM(parts[0])} on ${formatDate(d.firstDue, { year: true })}`;
  return `${d.count} × ${formatRM(parts[0])}, first on ${formatDate(d.firstDue, { year: true })}`;
}

/** Spell out how a transfer moves both accounts, e.g. paying Atome with UOB. */
function transferHint(state, d) {
  const from = byId(state.accounts, d.accountId);
  const to = byId(state.accounts, d.toAccountId);
  const bal = balances(state);
  const parts = [];
  if (to && isLiability(to)) {
    const info = accountInfo(to, bal.get(to.id) || 0);
    parts.push(info.owed ? `${to.name} owes ${formatRM(info.owed)}; this lowers it${to.limit ? ' and frees up the same amount of limit' : ''}.` : `${to.name} has nothing owing.`);
  }
  if (from && isLiability(from)) parts.push(`It counts as ${from.name} use this month and adds to what you owe on it.`);
  return parts.join(' ');
}

/** Full-size receipt, with a way to take it off the entry. */
function openReceiptViewer(id, { onRemove }) {
  openSheet({
    title: 'Receipt',
    render: () => html`
      <img class="receipt-full" alt="Receipt photo" data-receipt="${id}">
      <div class="row-btns">
        <button class="btn ghost danger-text" type="button" data-act="remove">Remove from entry</button>
        <button class="btn primary grow" type="button" data-act="close">Done</button>
      </div>`,
    after: (el) => el.querySelectorAll('img[data-receipt]').forEach(async (img) => { img.src = await receiptUrl(id); }),
    on: { remove: (api) => { api.close(); onRemove(); } },
  });
}

/** Goal, tax relief and receipt photos: all optional. */
function extrasBlock(state, d) {
  const goals = state.goals || [];
  const savingPick = savingsCategoryIds(state).has(d.categoryId);
  return html`
    ${d.type !== 'income' && goals.length ? html`
      <div class="field"><span>Towards a savings goal${savingPick ? '' : ' (optional)'}</span>${chips('goalId', [{ value: '', label: 'None' }, ...goals.map((g) => ({ value: g.id, label: g.name, color: g.color }))], d.goalId)}</div>
    ` : ''}
    ${d.type === 'expense' ? selectField({ name: 'taxRelief', label: 'Tax relief (optional)', value: d.taxRelief, options: [{ value: '', label: 'Not claimable' }, ...Object.entries(TAX_RELIEFS).map(([value, r]) => ({ value, label: r.label }))] }) : ''}
    <div class="field">
      <span>Receipts (optional)</span>
      <div class="receipts">
        ${d.receipts.map((id) => html`<button type="button" class="receipt-thumb" data-act="view-receipt" data-id="${id}" aria-label="Open receipt"><img alt="" data-receipt="${id}"></button>`)}
        ${d.receipts.length < 6 ? html`<label class="receipt-add"><input type="file" accept="image/*" name="receiptFile" hidden><span>+ Photo</span></label>` : ''}
      </div>
    </div>`;
}

function renderBody(state, d, today, editing) {
  const account = byId(state.accounts, d.accountId);
  const showMethod = account && account.type !== 'cash' && d.type !== 'income';
  const paylater = isPaylaterBuy(state, d);
  return html`
    <form class="form" novalidate>
      ${chips('type', TYPES, d.type)}
      ${moneyField({ name: 'amount', label: 'Amount', value: d.amount, autofocus: !editing })}
      ${d.type === 'transfer' ? html`
        <div class="field"><span>From</span>${chips('accountId', accountOptions(state), d.accountId)}</div>
        <div class="field"><span>To</span>${chips('toAccountId', accountOptions(state, d.accountId), d.toAccountId)}</div>
        ${transferHint(state, d) ? html`<p class="hint">${transferHint(state, d)}</p>` : ''}
      ` : html`
        <div class="field"><span>Category</span>${chips('categoryId', categoriesByUse(state, d.type).map((c) => ({ value: c.id, label: c.name, color: c.color })), d.categoryId)}</div>
        <div class="field"><span>${d.type === 'income' ? 'Into' : 'Paid with'}</span>${chips('accountId', accountOptions(state), d.accountId)}</div>
      `}
      ${showMethod ? html`<div class="field"><span>How</span>${chips('method', [{ value: '', label: 'Not set' }, ...METHODS.map((m) => ({ value: m, label: m }))], d.method)}</div>` : ''}
      ${paylater ? html`
        <div class="field"><span>Pay it in</span>${chips('count', COUNTS.map((n) => ({ value: String(n), label: n === 1 ? 'One go' : `${n} months` })), String(d.count))}</div>
        ${textField({ name: 'firstDue', label: 'First payment', type: 'date', value: d.firstDue })}
        ${d.showFee || d.fee ? moneyField({ name: 'fee', label: 'Fee or interest (total)', value: d.fee })
          : html`<button class="btn ghost small" type="button" data-act="show-fee">0% instalment · add a fee</button>`}
        <p class="hint strong" id="instalment-preview">${instalmentPreview(d)}</p>
      ` : ''}
      ${d.type === 'transfer' ? moneyField({ name: 'fee', label: 'Transfer fee (optional)', value: d.fee }) : ''}
      <div class="field">
        <span>Date</span>
        <div class="date-row">
          ${chips('date', [{ value: today, label: 'Today' }, { value: addDays(today, -1), label: 'Yesterday' }], d.date)}
          <input type="date" name="date" id="f-date" value="${d.date}" aria-label="Date">
        </div>
      </div>
      ${textField({ name: 'note', label: 'Note', value: d.note, placeholder: d.type === 'expense' ? 'e.g. Nasi lemak, Shopee order' : '' })}
      ${extrasBlock(state, d)}
      ${formError()}
      <div class="row-btns">
        ${editing ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
        <button class="btn primary grow" type="button" data-act="save">${editing ? 'Save changes' : 'Save'}</button>
      </div>
    </form>`;
}

/** Open the sheet. `tx` edits an existing entry; `prefill` seeds a new one. */
export function openTxSheet(ctx, { tx = null, prefill = {} } = {}) {
  const editing = Boolean(tx);
  let draft = syncFirstDue(ctx.state, makeDraft(ctx.state, ctx.today, tx, prefill));
  if (!tx) draft = savingsMethod(ctx.state, draft, INITIAL);

  const set = (api, patch) => {
    draft = savingsMethod(ctx.state, syncFirstDue(ctx.state, { ...draft, ...patch }), patch);
    api.rerender();
  };

  function onPick(api, { field, value }) {
    if (field === 'type') {
      const accountId = draft.accountId || defaultAccount(ctx.state, value);
      return set(api, { type: value, categoryId: '', toAccountId: '', accountId, count: 1 });
    }
    if (field === 'accountId') {
      const account = byId(ctx.state.accounts, value);
      const toAccountId = draft.toAccountId === value ? '' : draft.toAccountId;
      return set(api, { accountId: value, toAccountId, method: DEFAULT_METHOD[account?.type] ?? '', firstDueTouched: false, count: account?.type === 'paylater' ? draft.count : 1 });
    }
    if (field === 'count') return set(api, { count: Number(value) });
    if (field === 'categoryId' && savingsCategoryIds(ctx.state).has(value) && !draft.goalId && ctx.state.goals?.length === 1) {
      return set(api, { categoryId: value, goalId: ctx.state.goals[0].id });
    }
    if (field === 'date') return set(api, { date: value });
    return set(api, { [field]: value });
  }

  function save(api) {
    const amount = parseAmount(draft.amount);
    if (amount == null || amount === 0) return showError(api.el, 'Enter an amount, like 12.50');
    const paylater = isPaylaterBuy(ctx.state, draft);
    // The fee field only shows for pay later purchases and transfers; ignore anything left in it otherwise.
    const feeShown = paylater || draft.type === 'transfer';
    const fee = feeShown && draft.fee ? parseAmount(draft.fee) : 0;
    if (fee == null) return showError(api.el, 'The fee is not a valid amount.');
    const account = byId(ctx.state.accounts, draft.accountId);
    // Keep instalments on the bill's due day (e.g. the 31st) even when the first one lands in a short month.
    const anchorDay = !draft.firstDueTouched && account?.dueDay ? account.dueDay : Number(draft.firstDue.slice(8)) || undefined;
    const input = {
      ...(tx || {}),
      type: draft.type, amount, fee, date: draft.date, accountId: draft.accountId, toAccountId: draft.toAccountId,
      categoryId: draft.categoryId, method: draft.method, note: draft.note,
      receipts: draft.receipts, goalId: draft.type === 'income' ? '' : draft.goalId,
      taxRelief: draft.type === 'expense' ? draft.taxRelief : '',
      instalments: paylater ? { count: draft.count, firstDue: draft.firstDue, anchorDay } : null,
    };
    if (draft.type === 'income' || byId(ctx.state.accounts, draft.accountId)?.type === 'cash') input.method = '';
    const error = store.apply(saveTransaction(ctx.state, input));
    if (error) return showError(api.el, error);
    store.setUiPref(`lastAccount.${draft.type}`, draft.accountId);
    api.close();
    ctx.notify(editing ? 'Changes saved' : `Saved ${formatRM(amount)}`);
  }

  async function remove(api) {
    const yes = await confirmSheet({ title: 'Delete this entry?', message: 'Balances and reports will update. You can undo right after.', confirm: 'Delete', danger: true });
    if (!yes) return;
    api.close();
    ctx.commitWithUndo(deleteTransaction(ctx.state, tx.id), 'Entry deleted');
  }

  openSheet({
    title: editing ? 'Edit entry' : 'New entry',
    render: () => renderBody(ctx.state, draft, ctx.today, editing),
    on: {
      pick: onPick, save, delete: remove,
      'show-fee': (api) => set(api, { showFee: true }),
      'view-receipt': (api, { id }) => openReceiptViewer(id, {
        onRemove: () => set(api, { receipts: draft.receipts.filter((r) => r !== id) }),
      }),
    },
    after: (el, api) => {
      el.querySelectorAll('img[data-receipt]').forEach(async (img) => { img.src = await receiptUrl(img.dataset.receipt); });
      el.querySelector('[name="receiptFile"]')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const id = await addReceipt(file);
          set(api, { receipts: [...draft.receipts, id] });
        } catch (err) {
          showError(api.el, err.message || 'Could not add the photo.');
        }
      });
      const form = el.querySelector('form');
      form.addEventListener('submit', (e) => { e.preventDefault(); save(api); });
      form.addEventListener('input', (e) => {
        const { name, value } = e.target;
        if (!name || name === 'receiptFile') return;
        if (name === 'date') {
          if (value) set(api, { date: value });
          return;
        }
        draft = { ...draft, [name]: value, ...(name === 'firstDue' ? { firstDueTouched: true } : {}) };
        const preview = el.querySelector('#instalment-preview');
        if (preview) preview.textContent = instalmentPreview(draft);
      });
    },
  });
}
