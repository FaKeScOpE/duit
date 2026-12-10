// Savings goals: a target, an optional date and monthly plan, and money put towards it
// (entries tagged with the goal, like a monthly transfer, plus amounts added by hand).
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { PALETTE, SAVINGS_CATEGORY_ID } from '../defaults.js';
import { formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { byId, goalStatus } from '../model.js';
import { addGoalEntry, deleteGoal, deleteGoalEntry, saveGoal } from '../actions.js';
import * as store from '../store.js';
import { accountName, emptyState, formError, meter, moneyField, safeColor, textField, txRow } from './common.js';
import { openForm as openRecurringForm } from './bills.js';

export function render(ctx) {
  const goals = ctx.state.goals;
  return html`
    <section class="card">
      <div class="card-head"><h2>Savings goals</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${goals.length ? html`<div class="goal-grid">${goals.map((g) => {
        const s = goalStatus(g, ctx.today, ctx.state);
        return html`
          <button class="goal btn-reset" type="button" data-act="open" data-id="${g.id}" style="--c:${safeColor(g.color)}">
            <span class="goal-name">${g.name}</span>
            <span class="mid">${formatRM(s.saved)}</span>
            <span class="sub">of ${formatRM(g.target)}${g.targetDate ? ` by ${formatDate(g.targetDate, { year: true })}` : ''}</span>
            ${meter(s.pct, s.reached ? 'done' : 'ok')}
            <span class="sub">${planLine(g, s)}</span>
            ${g.keptWith ? html`<span class="sub">Kept in ${g.keptWith}</span>` : ''}
          </button>`;
      })}</div>` : emptyState('Europe trip, emergency fund, a new phone, raya: give each a target and a monthly amount, and link the transfer that funds it.', { act: 'new', label: 'Add a goal' })}
    </section>`;
}

/** One line on how the plan is going. */
function planLine(g, s) {
  if (s.reached) return 'Reached';
  if (g.monthly && s.months) return s.shortBy ? `${formatRM(g.monthly)}/month leaves you ${formatRM(s.shortBy)} short` : `On track at ${formatRM(g.monthly)}/month`;
  if (s.perMonth) return `Save ${formatRM(s.perMonth)} a month to make it`;
  return `${formatRM(s.left)} to go`;
}

function openGoalForm(ctx, goal = null) {
  let color = goal?.color || PALETTE[ctx.state.goals.length % PALETTE.length];
  openSheet({
    title: goal ? 'Edit goal' : 'New goal',
    render: () => html`
      <form class="form" novalidate>
        ${textField({ name: 'name', label: 'Name', value: goal?.name || '', placeholder: 'e.g. Emergency fund' })}
        ${moneyField({ name: 'target', label: 'Target', value: goal ? senToInput(goal.target) : '' })}
        ${textField({ name: 'targetDate', label: 'Target date (optional)', type: 'date', value: goal?.targetDate || '' })}
        ${moneyField({ name: 'monthly', label: 'Planned each month (optional)', value: goal?.monthly ? senToInput(goal.monthly) : '', hint: 'The app tells you if this is enough to reach the target by the date.' })}
        ${textField({ name: 'keptWith', label: 'Where the money is kept (optional)', value: goal?.keptWith || '', placeholder: "e.g. Wife's Maybank, ASB, Tabung Haji" })}
        <div class="field"><span>Colour</span><div class="swatches">${PALETTE.map((c) => html`<button type="button" class="swatch${c === color ? ' on' : ''}" style="--c:${c}" data-act="color" data-value="${c}" aria-label="Colour ${c}"></button>`)}</div></div>
        ${formError()}
        <div class="row-btns">
          ${goal ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    on: {
      color: (api, { value }) => {
        color = value;
        api.el.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.dataset.value === value));
      },
      save: (api) => {
        const f = readFields(api.el);
        const target = parseAmount(f.target);
        if (!target) return showError(api.el, 'Enter a target amount.');
        const monthly = f.monthly ? parseAmount(f.monthly) : 0;
        if (monthly == null) return showError(api.el, 'Check the monthly amount.');
        const error = store.apply(saveGoal(ctx.state, { id: goal?.id, name: f.name, target, targetDate: f.targetDate, monthly, keptWith: f.keptWith, color }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify('Goal saved');
      },
      delete: async (api) => {
        if (!(await confirmSheet({ title: `Delete ${goal.name}?`, message: 'Its history goes too. Money in your accounts is not affected.', confirm: 'Delete', danger: true }))) return;
        api.close();
        ctx.commitWithUndo(deleteGoal(ctx.state, goal.id), 'Goal deleted');
      },
    },
  });
}

function openGoal(ctx, id) {
  openSheet({
    title: byId(ctx.state.goals, id)?.name || 'Goal',
    render: () => {
      const g = byId(ctx.state.goals, id);
      if (!g) return html`<p class="muted">This goal was deleted.</p>`;
      const s = goalStatus(g, ctx.today, ctx.state);
      const entries = [...g.entries].sort((a, b) => (a.date < b.date ? 1 : -1));
      const linked = ctx.state.transactions.filter((t) => t.goalId === g.id).sort((a, b) => (a.date < b.date ? 1 : -1));
      const transfer = ctx.state.recurring.find((r) => r.goalId === g.id && r.active);
      return html`
        <p class="big">${formatRM(s.saved)}</p>
        <p class="sub">${s.pct}% of ${formatRM(g.target)}${g.targetDate ? ` by ${formatDate(g.targetDate, { year: true })}` : ''}${g.keptWith ? ` · kept in ${g.keptWith}` : ''}</p>
        ${meter(s.pct, s.reached ? 'done' : 'ok')}
        <p class="sub">${planLine(g, s)}${s.perMonth && g.monthly && s.shortBy ? ` · ${formatRM(s.perMonth)}/month would make it` : ''}</p>
        <div class="row-btns multi">
          <button class="btn primary grow" type="button" data-act="send">Record money sent</button>
          ${transfer ? '' : html`<button class="btn grow" type="button" data-act="monthly">Set up monthly transfer</button>`}
        </div>
        ${transfer ? html`
          <div class="row static">
            <span class="row-main"><span class="row-title">Every month: ${formatRM(transfer.amount)}</span><span class="row-sub">From ${accountName(ctx.state, transfer.accountId)} · next ${formatDate(transfer.nextDate, { year: true })}${transfer.autoPost ? ' · records itself' : ''}</span></span>
            <span class="row-end"><button class="btn small ghost" type="button" data-act="go" data-to="#/plan/bills">Change</button></span>
          </div>` : ''}
        <p class="hint">"Record money sent" takes it out of your account (e.g. Maybank to your wife) and counts it here as saved, not spent.</p>
        <h3>Add by hand</h3>
        <p class="hint">For money already saved before you started using the app, or interest earned.</p>
        <form class="form inline-form" novalidate>
          ${moneyField({ name: 'amount', label: 'Amount' })}
          ${textField({ name: 'note', label: 'Note (optional)' })}
          ${formError()}
          <div class="row-btns">
            <button class="btn" type="button" data-act="take">Take out</button>
            <button class="btn primary grow" type="button" data-act="add">Add savings</button>
          </div>
        </form>
        ${linked.length ? html`<h3>Sent from your accounts</h3><div class="rows">${linked.map((t) => txRow(ctx.state, t))}</div>` : ''}
        <h3>Added by hand</h3>
        ${entries.length ? html`<div class="rows">${entries.map((e) => html`
          <div class="row static">
            <span class="row-main"><span class="row-title">${e.note || (e.amount > 0 ? 'Added' : 'Taken out')}</span><span class="row-sub">${formatDate(e.date, { year: true })}</span></span>
            <span class="row-end"><span class="amt ${e.amount > 0 ? 'pos' : ''}">${formatRM(e.amount, { sign: true })}</span><button class="btn small ghost" type="button" data-act="remove-entry" data-id="${e.id}">Remove</button></span>
          </div>`)}</div>` : html`<p class="muted">Nothing saved yet.</p>`}
        <button class="btn ghost wide" type="button" data-act="edit">Edit goal</button>`;
    },
    on: {
      add: (api) => addEntry(ctx, api, id, 1),
      take: (api) => addEntry(ctx, api, id, -1),
      'remove-entry': (api, data) => {
        ctx.commitWithUndo(deleteGoalEntry(ctx.state, id, data.id), 'Removed');
        api.rerender();
      },
      edit: (api) => { api.close(); openGoalForm(ctx, byId(ctx.state.goals, id)); },
      send: (api) => {
        const g = byId(ctx.state.goals, id);
        api.close();
        ctx.openTx({ type: 'expense', categoryId: SAVINGS_CATEGORY_ID, goalId: id, amount: g.monthly || undefined, note: g.name });
      },
      monthly: (api) => {
        const g = byId(ctx.state.goals, id);
        api.close();
        openRecurringForm(ctx, null, { name: `${g.name} savings`, categoryId: SAVINGS_CATEGORY_ID, goalId: id, amountText: g.monthly ? senToInput(g.monthly) : '', autoPost: true });
      },
      'edit-tx': (api, { id: txId }) => { api.close(); ctx.viewTx(txId); },
      go: (api, { to }) => { api.close(); ctx.go(to); },
    },
  });
}

function addEntry(ctx, api, goalId, sign) {
  const f = readFields(api.el);
  const amount = parseAmount(f.amount);
  if (!amount) return showError(api.el, 'Enter an amount.');
  const error = store.apply(addGoalEntry(ctx.state, goalId, { amount: amount * sign, date: ctx.today, note: f.note }));
  if (error) return showError(api.el, error);
  api.rerender();
  ctx.notify(sign > 0 ? `Added ${formatRM(amount)}` : `Took out ${formatRM(amount)}`);
}

export const on = {
  new: (ctx) => openGoalForm(ctx),
  open: (ctx, { id }) => openGoal(ctx, id),
};
