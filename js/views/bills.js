// Recurring bills, subscriptions and income: record or skip each one when it comes due.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { FREQUENCIES, RECURRING_PRESETS, TAX_RELIEFS } from '../defaults.js';
import { dueLabel, formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { byId, savingsCategoryIds } from '../model.js';
import { deleteRecurring, postRecurring, saveRecurring, skipRecurring } from '../actions.js';
import * as store from '../store.js';
import { accountName, activeAccounts, activeCategories, badge, chips, emptyState, formError, moneyField, selectField, textField } from './common.js';

const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const TYPES = [{ value: 'expense', label: 'Bill' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' }];

function monthlyTotals(state) {
  let out = 0;
  let inc = 0;
  let saved = 0;
  const savingIds = savingsCategoryIds(state);
  for (const r of state.recurring) {
    if (!r.active) continue;
    const v = Math.round(r.amount * PER_MONTH[r.freq]);
    if (r.type === 'expense' && savingIds.has(r.categoryId)) saved += v;
    else if (r.type === 'expense') out += v;
    if (r.type === 'income') inc += v;
  }
  return { out, inc, saved };
}

export function render(ctx) {
  const items = [...ctx.state.recurring].sort((a, b) => Number(b.active) - Number(a.active) || (a.nextDate < b.nextDate ? -1 : 1));
  const totals = monthlyTotals(ctx.state);
  return html`
    <dl class="totals">
      <div><dt>Bills a month</dt><dd>${formatRM(totals.out)}</dd></div>
      <div><dt>Regular income</dt><dd class="pos">${formatRM(totals.inc)}</dd></div>
      ${totals.saved ? html`<div><dt>Saved a month</dt><dd class="pos">${formatRM(totals.saved)}</dd></div>` : ''}
    </dl>
    <section class="card">
      <div class="card-head"><h2>Repeating</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${items.length ? html`<div class="rows">${items.map((r) => {
        const cat = byId(ctx.state.categories, r.categoryId);
        const late = r.active && r.nextDate < ctx.today;
        return html`
          <div class="row static${r.active ? '' : ' off'}">
            <button class="row-hit" type="button" data-act="edit" data-id="${r.id}" aria-label="Edit ${r.name}"></button>
            ${badge(r.name, cat?.color || '#868e96')}
            <span class="row-main">
              <span class="row-title">${r.name}</span>
              <span class="row-sub">${r.active ? html`<span class="${late ? 'late' : ''}">${formatDate(r.nextDate)} · ${dueLabel(r.nextDate, ctx.today)}</span>` : 'Paused'} · ${FREQUENCIES[r.freq]} · ${accountName(ctx.state, r.accountId)}${r.autoPost ? ' · records itself' : ''}</span>
            </span>
            <span class="row-end">
              <span class="amt ${r.type === 'income' ? 'pos' : ''}">${formatRM(r.amount)}</span>
              ${r.active ? html`<span class="btn-pair"><button class="btn small ghost" type="button" data-act="skip" data-id="${r.id}">Skip</button><button class="btn small" type="button" data-act="post" data-id="${r.id}">Record</button></span>` : ''}
            </span>
          </div>`;
      })}</div>` : emptyState('Add rent, Unifi, phone, Netflix, PTPTN, insurance or your salary. They show up on Home when due.', { act: 'new', label: 'Add a bill' })}
    </section>`;
}

/** Ready-made items whose category still exists. */
const presetsFor = (state) => RECURRING_PRESETS.filter((p) => byId(state.categories, p.categoryId));

/** Add or edit a repeating item. `prefill` seeds a new one (e.g. a goal's monthly transfer). */
export function openForm(ctx, item = null, prefill = {}) {
  const today = ctx.today;
  const bank = activeAccounts(ctx.state).find((a) => a.type === 'bank') || activeAccounts(ctx.state)[0];
  let d = item
    ? { goalId: '', taxRelief: '', ...item, amountText: senToInput(item.amount) }
    : { name: '', type: 'expense', amountText: '', accountId: bank?.id || '', toAccountId: '', categoryId: '', freq: 'monthly', nextDate: today, autoPost: false, active: true, goalId: '', taxRelief: '', ...prefill };
  const goals = ctx.state.goals || [];
  const accounts = (exclude) => activeAccounts(ctx.state).filter((a) => a.id !== exclude).map((a) => ({ value: a.id, label: a.name, color: a.color }));
  openSheet({
    title: item ? 'Edit repeating item' : 'New repeating item',
    render: () => html`
      <form class="form" novalidate>
        ${item ? '' : html`<div class="field"><span>Quick pick</span><div class="chips">${presetsFor(ctx.state).map((p, i) => html`<button type="button" class="chip${d.name === p.name ? ' on' : ''}" data-act="preset" data-i="${i}">${p.name}</button>`)}</div></div>`}
        ${chips('type', TYPES, d.type)}
        ${textField({ name: 'name', label: 'Name', value: d.name, placeholder: 'e.g. Unifi, Rent, Salary' })}
        ${moneyField({ name: 'amountText', label: 'Amount', value: d.amountText, hint: 'For bills that change, use a typical amount. You can adjust it when recording.' })}
        ${d.type === 'transfer' ? '' : html`<div class="field"><span>Category</span>${chips('categoryId', activeCategories(ctx.state, d.type).map((c) => ({ value: c.id, label: c.name, color: c.color })), d.categoryId)}</div>`}
        <div class="field"><span>${d.type === 'income' ? 'Into' : 'From'}</span>${chips('accountId', accounts(''), d.accountId)}</div>
        ${d.type === 'transfer' ? html`<div class="field"><span>To</span>${chips('toAccountId', accounts(d.accountId), d.toAccountId)}</div>` : ''}
        <div class="field"><span>Repeats</span>${chips('freq', Object.entries(FREQUENCIES).map(([value, label]) => ({ value, label })), d.freq)}</div>
        ${d.type !== 'income' && goals.length ? html`<div class="field"><span>Towards a savings goal (optional)</span>${chips('goalId', [{ value: '', label: 'None' }, ...goals.map((g) => ({ value: g.id, label: g.name, color: g.color }))], d.goalId)}</div>` : ''}
        ${d.type === 'expense' ? selectField({ name: 'taxRelief', label: 'Tax relief (optional)', value: d.taxRelief, options: [{ value: '', label: 'Not claimable' }, ...Object.entries(TAX_RELIEFS).map(([value, r]) => ({ value, label: r.label }))] }) : ''}
        ${textField({ name: 'nextDate', label: 'Next date', type: 'date', value: d.nextDate })}
        <label class="toggle"><input type="checkbox" name="autoPost"${d.autoPost ? html` checked` : ''}><span>Record it automatically on the date<small>Best for fixed amounts like auto-debits and salary.</small></span></label>
        ${item ? html`<label class="toggle"><input type="checkbox" name="active"${d.active ? html` checked` : ''}><span>Active<small>Turn off to pause without deleting.</small></span></label>` : ''}
        ${formError()}
        <div class="row-btns">
          ${item ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    after: (el) => el.querySelector('form').addEventListener('input', () => { d = { ...d, ...readFields(el) }; }),
    on: {
      preset: (api, { i }) => {
        const p = presetsFor(ctx.state)[Number(i)];
        d = { ...d, ...readFields(api.el), name: p.name, type: p.type || 'expense', categoryId: p.categoryId, freq: p.freq, method: p.method || '', taxRelief: p.tax || '', toAccountId: '' };
        api.rerender();
      },
      pick: (api, { field, value }) => {
        d = { ...d, ...readFields(api.el), [field]: value };
        if (field === 'type') d = { ...d, categoryId: '', toAccountId: '' };
        api.rerender();
      },
      save: (api) => {
        d = { ...d, ...readFields(api.el) };
        const amount = parseAmount(d.amountText);
        if (!amount) return showError(api.el, 'Enter an amount, like 129.00');
        const error = store.apply(saveRecurring(ctx.state, { ...d, id: item?.id, amount, active: item ? d.active : true }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify(item ? 'Saved' : `${d.name} added`);
      },
      delete: async (api) => {
        if (!(await confirmSheet({ title: `Delete ${item.name}?`, message: 'Past entries it recorded stay in your activity.', confirm: 'Delete', danger: true }))) return;
        api.close();
        ctx.commitWithUndo(deleteRecurring(ctx.state, item.id), `${item.name} deleted`);
      },
    },
  });
}

/** Record with a chance to change this month's amount (useful for TNB, water, card bills). */
function openRecord(ctx, item) {
  openSheet({
    title: `Record ${item.name}`,
    render: () => html`
      <form class="form" novalidate>
        ${moneyField({ name: 'amount', label: 'Amount this time', value: senToInput(item.amount), autofocus: true })}
        ${textField({ name: 'date', label: 'Date', type: 'date', value: item.nextDate <= ctx.today ? item.nextDate : ctx.today })}
        ${formError()}
        <button class="btn primary wide" type="button" data-act="save">Record</button>
      </form>`,
    on: {
      save: (api) => {
        const f = readFields(api.el);
        const amount = parseAmount(f.amount);
        if (!amount) return showError(api.el, 'Enter an amount.');
        const result = postRecurring(ctx.state, item.id, { amount, date: f.date });
        if (result.error) return showError(api.el, result.error);
        api.close();
        ctx.commitWithUndo(result, `Recorded ${item.name}`);
      },
    },
  });
}

export const on = {
  new: (ctx) => openForm(ctx),
  edit: (ctx, { id }) => openForm(ctx, byId(ctx.state.recurring, id)),
  post: (ctx, { id }) => openRecord(ctx, byId(ctx.state.recurring, id)),
  skip: (ctx, { id }) => {
    const r = byId(ctx.state.recurring, id);
    ctx.commitWithUndo(skipRecurring(ctx.state, id), `Skipped ${r.name} this time`);
  },
};
