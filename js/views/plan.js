// Plan tab: a shell with six sections, each in its own module.
import { html } from '../ui/dom.js';
import * as bills from './bills.js';
import * as paylater from './paylater.js';
import * as budgets from './budgets.js';
import * as goals from './goals.js';
import * as debts from './debts.js';
import * as reminders from './reminders.js';

const SECTIONS = [
  { id: 'bills', label: 'Bills', mod: bills },
  { id: 'paylater', label: 'Cards & pay later', mod: paylater },
  { id: 'budgets', label: 'Budgets', mod: budgets },
  { id: 'goals', label: 'Goals', mod: goals },
  { id: 'debts', label: 'Debts', mod: debts },
  { id: 'reminders', label: 'Reminders', mod: reminders },
];

const current = (ctx) => SECTIONS.find((s) => s.id === ctx.route.sub) || SECTIONS[0];

export function render(ctx) {
  const section = current(ctx);
  return html`
    <header class="top"><h1>Plan</h1></header>
    <nav class="tabs scroll-x" aria-label="Plan sections">
      ${SECTIONS.map((s) => html`<a href="#/plan/${s.id}" class="tab${s === section ? ' on' : ''}"${s === section ? html` aria-current="page"` : ''}>${s.label}</a>`)}
    </nav>
    ${section.mod.render(ctx)}`;
}

export function after(root, ctx) {
  current(ctx).mod.after?.(root, ctx);
}

/** Route clicks to whichever section is showing. */
export const on = new Proxy({}, {
  get: (_, act) => (ctx, data, el) => current(ctx).mod.on?.[act]?.(ctx, data, el),
  has: () => true,
});
