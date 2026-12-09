// Money between you and friends or family: who owes whom, and repayments so far.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { dueLabel, formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { byId, debtStatus, debtTotals } from '../model.js';
import { addDebtPayment, deleteDebt, deleteDebtPayment, saveDebt } from '../actions.js';
import * as store from '../store.js';
import { badge, chips, emptyState, formError, meter, moneyField, textField } from './common.js';

const DIRECTIONS = [{ value: 'lent', label: 'They owe me' }, { value: 'borrowed', label: 'I owe them' }];

export function render(ctx) {
  const totals = debtTotals(ctx.state);
  const list = [...ctx.state.debts].map((d) => ({ d, s: debtStatus(d) })).sort((a, b) => Number(a.s.settled) - Number(b.s.settled) || (a.d.date < b.d.date ? 1 : -1));
  return html`
    <dl class="totals">
      <div><dt>Owed to you</dt><dd class="pos">${formatRM(totals.owedToMe)}</dd></div>
      <div><dt>You owe</dt><dd>${formatRM(totals.iOwe)}</dd></div>
    </dl>
    <section class="card">
      <div class="card-head"><h2>People</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${list.length ? html`<div class="rows">${list.map(({ d, s }) => html`
        <button class="row${s.settled ? ' off' : ''}" type="button" data-act="open" data-id="${d.id}">
          ${badge(d.person, d.direction === 'lent' ? '#0e9f6e' : '#e8590c')}
          <span class="row-main">
            <span class="row-title">${d.person}${d.note ? ` · ${d.note}` : ''}</span>
            <span class="row-sub">${s.settled ? 'Settled' : d.direction === 'lent' ? 'Owes you' : 'You owe'}${!s.settled && d.dueDate ? html` · <span class="${d.dueDate < ctx.today ? 'late' : ''}">${dueLabel(d.dueDate, ctx.today)}</span>` : ''}</span>
            ${s.paid && !s.settled ? meter(s.pct, 'ok') : ''}
          </span>
          <span class="amt ${d.direction === 'lent' && !s.settled ? 'pos' : ''}">${formatRM(s.remaining || d.amount)}</span>
        </button>`)}</div>` : emptyState('Lent a friend money for concert tickets? Borrowed from family? Keep track here.', { act: 'new', label: 'Add a record' })}
    </section>
    <p class="hint">These are kept apart from your accounts. If money actually moved, record it as an entry as well.</p>`;
}

function openForm(ctx, debt = null) {
  let direction = debt?.direction || 'lent';
  openSheet({
    title: debt ? 'Edit record' : 'New record',
    render: () => html`
      <form class="form" novalidate>
        ${chips('direction', DIRECTIONS, direction)}
        ${textField({ name: 'person', label: 'Person', value: debt?.person || '', placeholder: 'Name' })}
        ${moneyField({ name: 'amount', label: 'Amount', value: debt ? senToInput(debt.amount) : '' })}
        <div class="two">
          ${textField({ name: 'date', label: 'Date', type: 'date', value: debt?.date || ctx.today })}
          ${textField({ name: 'dueDate', label: 'Pay back by (optional)', type: 'date', value: debt?.dueDate || '' })}
        </div>
        ${textField({ name: 'note', label: 'What for (optional)', value: debt?.note || '' })}
        ${formError()}
        <div class="row-btns">
          ${debt ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    on: {
      pick: (api, { value }) => {
        direction = value;
        api.el.querySelectorAll('[data-field="direction"]').forEach((b) => {
          b.classList.toggle('on', b.dataset.value === value);
          b.setAttribute('aria-checked', String(b.dataset.value === value));
        });
      },
      save: (api) => {
        const f = readFields(api.el);
        const amount = parseAmount(f.amount);
        if (!amount) return showError(api.el, 'Enter an amount.');
        const error = store.apply(saveDebt(ctx.state, { ...f, id: debt?.id, direction, amount }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify('Saved');
      },
      delete: async (api) => {
        if (!(await confirmSheet({ title: 'Delete this record?', message: 'Its repayments are deleted too.', confirm: 'Delete', danger: true }))) return;
        api.close();
        ctx.commitWithUndo(deleteDebt(ctx.state, debt.id), 'Record deleted');
      },
    },
  });
}

function openDebt(ctx, id) {
  openSheet({
    title: byId(ctx.state.debts, id)?.person || 'Record',
    render: () => {
      const d = byId(ctx.state.debts, id);
      if (!d) return html`<p class="muted">This record was deleted.</p>`;
      const s = debtStatus(d);
      return html`
        <p class="label">${d.direction === 'lent' ? `${d.person} still owes you` : `You still owe ${d.person}`}</p>
        <p class="big">${formatRM(s.remaining)}</p>
        <p class="sub">${formatRM(s.paid)} of ${formatRM(d.amount)} paid back · since ${formatDate(d.date, { year: true })}</p>
        ${meter(s.pct, s.settled ? 'done' : 'ok')}
        ${s.settled ? '' : html`
          <form class="form inline-form" novalidate>
            ${moneyField({ name: 'amount', label: 'Repayment', value: senToInput(s.remaining) })}
            ${formError()}
            <button class="btn primary wide" type="button" data-act="pay">Record repayment</button>
          </form>`}
        <h3>Repayments</h3>
        ${d.payments.length ? html`<div class="rows">${[...d.payments].reverse().map((p) => html`
          <div class="row static"><span class="row-main"><span class="row-title">${formatRM(p.amount)}</span><span class="row-sub">${formatDate(p.date, { year: true })}</span></span>
          <button class="btn small ghost" type="button" data-act="remove-pay" data-id="${p.id}">Remove</button></div>`)}</div>` : html`<p class="muted">None yet.</p>`}
        <button class="btn ghost wide" type="button" data-act="edit">Edit record</button>`;
    },
    on: {
      pay: (api) => {
        const amount = parseAmount(readFields(api.el).amount);
        if (!amount) return showError(api.el, 'Enter an amount.');
        const error = store.apply(addDebtPayment(ctx.state, id, { amount, date: ctx.today }));
        if (error) return showError(api.el, error);
        api.rerender();
        ctx.notify(`Recorded ${formatRM(amount)}`);
      },
      'remove-pay': (api, data) => {
        ctx.commitWithUndo(deleteDebtPayment(ctx.state, id, data.id), 'Repayment removed');
        api.rerender();
      },
      edit: (api) => { api.close(); openForm(ctx, byId(ctx.state.debts, id)); },
    },
  });
}

export const on = {
  new: (ctx) => openForm(ctx),
  open: (ctx, { id }) => openDebt(ctx, id),
};
