// Reminders for dates that are not payments: passport, road tax, warranty, car service, e-Filing.
import { html, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { REMINDER_PRESETS, REMINDER_REPEATS } from '../defaults.js';
import { addDays, dueLabel, formatDate } from '../money.js';
import { byId } from '../model.js';
import { completeReminder, deleteReminder, saveReminder } from '../actions.js';
import { toICS } from '../backup.js';
import * as store from '../store.js';
import { chips, emptyState, formError, textField } from './common.js';
import { shareOrDownload } from './settings.js';

const LEADS = [0, 3, 7, 14, 30, 60, 90, 180];
const leadLabel = (n) => (n === 0 ? 'On the day' : n < 30 ? `${n} days before` : `${Math.round(n / 30)} month${n >= 60 ? 's' : ''} before`);

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

function reminderRow(ctx, r) {
  const showing = addDays(r.date, -r.lead) <= ctx.today;
  const late = r.date < ctx.today;
  return html`
    <div class="row static${r.done ? ' off' : ''}">
      <button class="row-hit" type="button" data-act="edit" data-id="${r.id}" aria-label="Edit ${r.name}"></button>
      <span class="row-main">
        <span class="row-title">${r.name}</span>
        <span class="row-sub"><span class="${late && !r.done ? 'late' : ''}">${formatDate(r.date, { year: true })}${r.done ? '' : ` · ${dueLabel(r.date, ctx.today)}`}</span> · ${REMINDER_REPEATS[r.repeat]}${r.note ? ` · ${r.note}` : ''}</span>
      </span>
      ${r.done ? '' : html`<span class="row-end">${showing ? html`<button class="btn small" type="button" data-act="done" data-id="${r.id}">Done</button>` : html`<small class="muted">${leadLabel(r.lead)}</small>`}</span>`}
    </div>`;
}

export function render(ctx) {
  const list = ctx.state.reminders || [];
  const open = list.filter((r) => !r.done).sort(byDate);
  const done = list.filter((r) => r.done).sort(byDate).reverse();
  return html`
    <section class="card">
      <div class="card-head"><h2>Reminders</h2><button class="btn small primary" type="button" data-act="new">Add</button></div>
      ${open.length ? html`<div class="rows">${open.map((r) => reminderRow(ctx, r))}</div>`
        : emptyState('Passport expiry before the Europe trip, road tax, car insurance, warranties, car service, tax e-Filing. They show on Home when it is time.', { act: 'new', label: 'Add a reminder' })}
      ${done.length ? html`<h3>Done</h3><div class="rows">${done.map((r) => reminderRow(ctx, r))}</div>` : ''}
    </section>
    <section class="card">
      <h2>Alerts on your iPhone</h2>
      <p class="hint">Apps added to the Home Screen can't send their own alerts. This puts your reminders, repeating bills and card due days into the Calendar app, which alerts you on time.</p>
      <button class="btn wide" type="button" data-act="calendar">Add to iPhone Calendar</button>
      <p class="hint">On iPhone: open the file, then tap "Add All". After adding new bills, do it again: events already added are updated, not doubled.</p>
    </section>`;
}

function openReminderForm(ctx, item = null) {
  let d = item ? { ...item, lead: String(item.lead) } : { name: '', date: addDays(ctx.today, 30), repeat: 'none', lead: '30', note: '' };
  openSheet({
    title: item ? 'Edit reminder' : 'New reminder',
    render: () => html`
      <form class="form" novalidate>
        ${item ? '' : html`<div class="field"><span>Quick pick</span><div class="chips">${REMINDER_PRESETS.map((p, i) => html`<button type="button" class="chip${d.name === p.name ? ' on' : ''}" data-act="preset" data-i="${i}">${p.name}</button>`)}</div></div>`}
        ${textField({ name: 'name', label: 'What', value: d.name, placeholder: 'e.g. Passport expires' })}
        ${textField({ name: 'date', label: 'Date', type: 'date', value: d.date })}
        <div class="field"><span>Repeats</span>${chips('repeat', Object.entries(REMINDER_REPEATS).map(([value, label]) => ({ value, label })), d.repeat)}</div>
        <div class="field"><span>Show it on Home</span>${chips('lead', LEADS.map((n) => ({ value: String(n), label: leadLabel(n) })), d.lead)}</div>
        ${textField({ name: 'note', label: 'Note (optional)', value: d.note, placeholder: 'e.g. Policy no., where the document is' })}
        ${formError()}
        <div class="row-btns">
          ${item ? html`<button class="btn ghost danger-text" type="button" data-act="delete">Delete</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    after: (el) => el.querySelector('form').addEventListener('input', () => { d = { ...d, ...readFields(el) }; }),
    on: {
      preset: (api, { i }) => {
        const p = REMINDER_PRESETS[Number(i)];
        d = { ...d, ...readFields(api.el), name: p.name, repeat: p.repeat, lead: String(p.lead) };
        api.rerender();
      },
      pick: (api, { field, value }) => {
        d = { ...d, ...readFields(api.el), [field]: value };
        api.rerender();
      },
      save: (api) => {
        d = { ...d, ...readFields(api.el) };
        const error = store.apply(saveReminder(ctx.state, { ...d, id: item?.id, lead: Number(d.lead) }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify(item ? 'Reminder saved' : `${d.name} added`);
      },
      delete: async (api) => {
        if (!(await confirmSheet({ title: `Delete ${item.name}?`, confirm: 'Delete', danger: true }))) return;
        api.close();
        ctx.commitWithUndo(deleteReminder(ctx.state, item.id), 'Reminder deleted');
      },
    },
  });
}

/** Tick off a reminder (also used from Home). */
export function markDone(ctx, id) {
  const r = byId(ctx.state.reminders || [], id);
  if (!r) return;
  ctx.commitWithUndo(completeReminder(ctx.state, id), r.repeat === 'none' ? `${r.name}: done` : `${r.name}: next one set`);
}

export async function exportCalendar(ctx) {
  const done = await shareOrDownload('duit-reminders.ics', toICS(ctx.state, ctx.today), 'text/calendar');
  if (done) ctx.notify('Calendar file ready');
}

export const on = {
  new: (ctx) => openReminderForm(ctx),
  edit: (ctx, { id }) => openReminderForm(ctx, byId(ctx.state.reminders || [], id)),
  done: (ctx, { id }) => markDone(ctx, id),
  calendar: (ctx) => exportCalendar(ctx),
};
