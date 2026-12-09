// Small pieces of markup shared by several screens.
import { html, raw } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatRM } from '../money.js';
import { byId } from '../model.js';

const HEX = /^#[0-9a-f]{6}$/i;

/** Colours come from saved data, so only a plain hex value may reach a style attribute. */
export const safeColor = (c) => (HEX.test(c || '') ? c : '#868e96');

export function badge(name, color, size = '') {
  const letter = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return html`<span class="badge ${size}" style="--c:${raw(safeColor(color))}" aria-hidden="true">${letter}</span>`;
}

export const accountName = (state, id) => byId(state.accounts, id)?.name || 'Deleted account';
export const categoryOf = (state, id) => byId(state.categories, id);

export function txTitle(state, t) {
  if (t.note) return t.note;
  if (t.type === 'transfer') return `To ${accountName(state, t.toAccountId)}`;
  return categoryOf(state, t.categoryId)?.name || 'Uncategorised';
}

export function txSubtitle(state, t) {
  const bits = [];
  if (t.type === 'transfer') bits.push(`${accountName(state, t.accountId)} → ${accountName(state, t.toAccountId)}`);
  else {
    if (t.note) bits.push(categoryOf(state, t.categoryId)?.name || 'Uncategorised');
    bits.push(accountName(state, t.accountId));
  }
  if (t.method) bits.push(t.method);
  if (t.instalments?.count > 1) bits.push(`${t.instalments.count} instalments`);
  if (t.fee) bits.push(`fee ${formatRM(t.fee)}`);
  if (t.goalId) bits.push(`for ${byId(state.goals || [], t.goalId)?.name || 'a goal'}`);
  if (t.taxRelief) bits.push('tax relief');
  if (t.receipts?.length) bits.push(t.receipts.length > 1 ? `${t.receipts.length} receipts` : 'receipt');
  return bits.join(' · ');
}

export function txAmount(t) {
  if (t.type === 'income') return html`<span class="amt pos">${formatRM(t.amount, { sign: true })}</span>`;
  if (t.type === 'expense') return html`<span class="amt">${formatRM(-t.amount)}</span>`;
  return html`<span class="amt muted">${formatRM(t.amount)}</span>`;
}

export function txRow(state, t) {
  const cat = categoryOf(state, t.categoryId);
  const mark = t.type === 'transfer'
    ? html`<span class="badge xfer" aria-hidden="true">${icon('swap', 18)}</span>`
    : badge(cat?.name, cat?.color);
  return html`
    <button class="row" type="button" data-act="edit-tx" data-id="${t.id}">
      ${mark}
      <span class="row-main"><span class="row-title">${txTitle(state, t)}</span><span class="row-sub">${txSubtitle(state, t)}</span></span>
      ${txAmount(t)}
    </button>`;
}

export function periodNav(period, offset, prefix) {
  return html`
    <div class="period-nav">
      <button class="icon-btn" type="button" data-act="${prefix}-prev" aria-label="Previous period">${icon('left', 20)}</button>
      <span class="period-label">${period.label}</span>
      <button class="icon-btn" type="button" data-act="${prefix}-next" aria-label="Next period"${offset >= 0 ? raw(' disabled') : ''}>${icon('right', 20)}</button>
    </div>`;
}

export function meter(pct, status = 'ok', marker = null) {
  const width = Math.max(0, Math.min(100, pct));
  return html`<span class="meter ${status}"><span style="width:${width}%"></span>${marker == null ? '' : html`<i style="left:${Math.min(100, marker)}%"></i>`}</span>`;
}

export function emptyState(text, action = null) {
  return html`<div class="empty"><p>${text}</p>${action ? html`<button class="btn primary" type="button" data-act="${action.act}">${action.label}</button>` : ''}</div>`;
}

/** Pill buttons that set one field of a sheet's draft. */
export function chips(field, options, selected, { wrap = true } = {}) {
  return html`<div class="chips${wrap ? '' : ' scroll-x'}" role="radiogroup">${options.map((o) => html`
    <button type="button" class="chip${o.value === selected ? ' on' : ''}" role="radio" aria-checked="${o.value === selected ? 'true' : 'false'}" data-act="pick" data-field="${field}" data-value="${o.value}">${o.color ? badge(o.label, o.color, 'xs') : ''}${o.label}</button>`)}</div>`;
}

export function moneyField({ name, label, value = '', hint = '', autofocus = false }) {
  return html`
    <label class="field">
      <span>${label}</span>
      <span class="money-input"><b>RM</b><input name="${name}" id="f-${name}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${value}"${autofocus ? raw(' autofocus') : ''}></span>
      ${hint ? html`<small>${hint}</small>` : ''}
    </label>`;
}

export function textField({ name, label, value = '', type = 'text', placeholder = '', hint = '', attrs = '' }) {
  return html`
    <label class="field">
      <span>${label}</span>
      <input name="${name}" id="f-${name}" type="${type}" value="${value}" placeholder="${placeholder}" autocomplete="off"${raw(attrs ? ` ${attrs}` : '')}>
      ${hint ? html`<small>${hint}</small>` : ''}
    </label>`;
}

export function selectField({ name, label, options, value = '' }) {
  return html`
    <label class="field">
      <span>${label}</span>
      <select name="${name}" id="f-${name}">${options.map((o) => html`<option value="${o.value}"${o.value === value ? raw(' selected') : ''}>${o.label}</option>`)}</select>
    </label>`;
}

export const formError = () => html`<p class="form-error" role="alert" hidden></p>`;

export const activeAccounts = (state) => state.accounts.filter((a) => !a.archived);
export const activeCategories = (state, kind) => state.categories.filter((c) => !c.archived && c.kind === kind);
