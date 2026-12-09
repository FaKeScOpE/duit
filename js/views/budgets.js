// Monthly budgets: overall and per category, with a marker for how far through the month you are.
import { html, openSheet, readFields, showError } from '../ui/dom.js';
import { daysBetween, formatRM, parseAmount, periodDays, senToInput } from '../money.js';
import { budgetStatus, byId, periodSummary } from '../model.js';
import { deleteBudget, saveBudget } from '../actions.js';
import * as store from '../store.js';
import { activeCategories, badge, emptyState, formError, meter, moneyField, selectField } from './common.js';

export function render(ctx) {
  const period = ctx.currentPeriod();
  const days = periodDays(period);
  const elapsed = Math.min(days, daysBetween(period.start, ctx.today) + 1);
  const daysLeft = days - elapsed + 1;
  const elapsedPct = Math.round((elapsed / days) * 100);
  const rows = budgetStatus(ctx.state, period, ctx.today).sort((a, b) => (a.budget.categoryId ? 1 : 0) - (b.budget.categoryId ? 1 : 0) || b.pct - a.pct);
  const budgeted = new Set(ctx.state.budgets.map((b) => b.categoryId));
  const unbudgeted = periodSummary(ctx.state, period).byCategory.filter((c) => !budgeted.has(c.id)).slice(0, 6);
  return html`
    <p class="hint">${period.label} · day ${elapsed} of ${days}. The thin mark on each bar shows where you would be if you spent evenly.</p>
    <section class="card">
      <div class="card-head"><h2>Budgets</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${rows.length ? html`<div class="budget-list">${rows.map((r) => {
        const cat = r.budget.categoryId ? byId(ctx.state.categories, r.budget.categoryId) : null;
        const perDay = r.left > 0 ? Math.floor(r.left / daysLeft) : 0;
        return html`
          <button class="budget-line btn-reset" type="button" data-act="edit" data-id="${r.budget.id}">
            <div class="budget-top">
              <span class="with-badge">${cat ? badge(cat.name, cat.color, 'xs') : ''}${cat ? cat.name : 'All spending'}</span>
              <span class="amt">${formatRM(r.spent)} <span class="muted">of ${formatRM(r.budget.limit)}</span></span>
            </div>
            ${meter(r.pct, r.status, elapsedPct)}
            <p class="sub ${r.status === 'over' ? 'neg' : r.aheadOfPace ? 'late' : ''}">${r.status === 'over'
              ? `${formatRM(-r.left)} over budget`
              : `${formatRM(r.left)} left · about ${formatRM(perDay)} a day${r.aheadOfPace ? ' · spending faster than planned' : ''}`}</p>
          </button>`;
      })}</div>` : emptyState('Set a monthly limit for all spending, or for categories like Food or Shopping.', { act: 'new', label: 'Add a budget' })}
    </section>
    ${unbudgeted.length ? html`
      <section class="card">
        <div class="card-head"><h2>Spending with no budget</h2></div>
        <div class="rows">${unbudgeted.map((u) => {
          const cat = byId(ctx.state.categories, u.id);
          return html`<button class="row" type="button" data-act="new" data-cat="${u.id}">${badge(cat?.name, cat?.color)}<span class="row-main"><span class="row-title">${cat?.name || 'Other'}</span><span class="row-sub">Tap to set a budget</span></span><span class="amt">${formatRM(u.amount)}</span></button>`;
        })}</div>
      </section>` : ''}`;
}

function openForm(ctx, budget = null, presetCategory = '') {
  const taken = new Set(ctx.state.budgets.filter((b) => b.id !== budget?.id).map((b) => b.categoryId));
  const options = [{ value: '', label: 'All spending (overall)' }, ...activeCategories(ctx.state, 'expense').map((c) => ({ value: c.id, label: c.name }))]
    .filter((o) => !taken.has(o.value));
  const selected = budget ? budget.categoryId : presetCategory || options[0]?.value || '';
  openSheet({
    title: budget ? 'Edit budget' : 'New budget',
    render: () => html`
      <form class="form" novalidate>
        ${selectField({ name: 'categoryId', label: 'For', options, value: selected })}
        ${moneyField({ name: 'limit', label: 'Monthly limit', value: budget ? senToInput(budget.limit) : '', autofocus: !budget })}
        ${formError()}
        <div class="row-btns">
          ${budget ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    on: {
      save: (api) => {
        const f = readFields(api.el);
        const limit = parseAmount(f.limit);
        if (!limit) return showError(api.el, 'Enter a monthly limit, like 800');
        let state = ctx.state;
        if (budget && budget.categoryId !== f.categoryId) state = deleteBudget(state, budget.id).state;
        const error = store.apply(saveBudget(state, { categoryId: f.categoryId, limit }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify('Budget saved');
      },
      delete: (api) => {
        api.close();
        ctx.commitWithUndo(deleteBudget(ctx.state, budget.id), 'Budget deleted');
      },
    },
  });
}

export const on = {
  new: (ctx, { cat }) => openForm(ctx, null, cat || ''),
  edit: (ctx, { id }) => openForm(ctx, byId(ctx.state.budgets, id)),
};
