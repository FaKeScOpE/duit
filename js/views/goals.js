// Savings goals: a target, an optional date, and money put in or taken out over time.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { PALETTE } from '../defaults.js';
import { formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { byId, goalStatus } from '../model.js';
import { addGoalEntry, deleteGoal, deleteGoalEntry, saveGoal } from '../actions.js';
import * as store from '../store.js';
import { emptyState, formError, meter, moneyField, safeColor, textField } from './common.js';

export function render(ctx) {
  const goals = ctx.state.goals;
  return html`
    <section class="card">
      <div class="card-head"><h2>Savings goals</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${goals.length ? html`<div class="goal-grid">${goals.map((g) => {
        const s = goalStatus(g, ctx.today);
        return html`
          <button class="goal btn-reset" type="button" data-act="open" data-id="${g.id}" style="--c:${safeColor(g.color)}">
            <span class="goal-name">${g.name}</span>
            <span class="mid">${formatRM(s.saved)}</span>
            <span class="sub">of ${formatRM(g.target)}${g.targetDate ? ` by ${formatDate(g.targetDate, { year: true })}` : ''}</span>
            ${meter(s.pct, s.reached ? 'done' : 'ok')}
            <span class="sub">${s.reached ? 'Reached' : s.perMonth ? `Save ${formatRM(s.perMonth)} a month to make it` : `${formatRM(s.left)} to go`}</span>
          </button>`;
      })}</div>` : emptyState('Emergency fund, a new phone, raya, a trip: give each a target and watch it fill.', { act: 'new', label: 'Add a goal' })}
    </section>`;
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
        const error = store.apply(saveGoal(ctx.state, { id: goal?.id, name: f.name, target, targetDate: f.targetDate, color }));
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
      const s = goalStatus(g, ctx.today);
      const entries = [...g.entries].sort((a, b) => (a.date < b.date ? 1 : -1));
      return html`
        <p class="big">${formatRM(s.saved)}</p>
        <p class="sub">${s.pct}% of ${formatRM(g.target)}${s.perMonth ? ` · ${formatRM(s.perMonth)} a month to reach it on time` : ''}</p>
        ${meter(s.pct, s.reached ? 'done' : 'ok')}
        <form class="form inline-form" novalidate>
          ${moneyField({ name: 'amount', label: 'Amount' })}
          ${textField({ name: 'note', label: 'Note (optional)' })}
          ${formError()}
          <div class="row-btns">
            <button class="btn" type="button" data-act="take">Take out</button>
            <button class="btn primary grow" type="button" data-act="add">Add savings</button>
          </div>
        </form>
        <p class="hint">Goals track money you set aside. They do not move money between accounts.</p>
        <h3>History</h3>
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
