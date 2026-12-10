// Read-only view of one entry: what, how much, where from, and its receipt photos. Edit is a button away.
import { html, openSheet } from '../ui/dom.js';
import { TAX_RELIEFS } from '../defaults.js';
import { formatDate, formatRM } from '../money.js';
import { byId, paylaterSchedule, purchaseProgress } from '../model.js';
import { receiptUrl } from '../receipts.js';
import { accountName, badge, categoryOf, txTitle } from './common.js';

const TYPE_LABEL = { expense: 'Money out', income: 'Money in', transfer: 'Transfer' };

const fact = (label, value) => (value ? html`<div class="fact"><dt>${label}</dt><dd>${value}</dd></div>` : '');

function amountLine(t) {
  if (t.type === 'income') return html`<p class="big pos">${formatRM(t.amount, { sign: true })}</p>`;
  if (t.type === 'expense') return html`<p class="big">${formatRM(-t.amount)}</p>`;
  return html`<p class="big">${formatRM(t.amount)}</p>`;
}

/** Instalment progress for a pay later purchase, e.g. "3 × RM 99.66 · 1 of 3 paid · next RM 99.66 on 10 Jan 2027". */
function instalmentLine(state, t, today) {
  if (!t.instalments) return '';
  const account = byId(state.accounts, t.accountId);
  if (!account) return '';
  const p = purchaseProgress(paylaterSchedule(state, account, today), t.id);
  const base = t.instalments.count > 1 ? `${t.instalments.count} × ${formatRM(p.rows[0]?.amount || 0)}` : 'Pay in one go';
  if (!p.next) return `${base} · all paid`;
  return `${base} · ${p.paidCount} of ${p.count} paid · next ${formatRM(p.next.remaining)} on ${formatDate(p.next.due, { year: true })}`;
}

function details(state, t, today) {
  const cat = categoryOf(state, t.categoryId);
  const goal = t.goalId ? byId(state.goals || [], t.goalId) : null;
  const repeat = t.recurringId ? byId(state.recurring, t.recurringId) : null;
  return html`
    <dl class="facts">
      ${fact('Type', TYPE_LABEL[t.type])}
      ${fact('Date', formatDate(t.date, { weekday: true, year: true }))}
      ${t.type === 'transfer'
        ? html`${fact('From', accountName(state, t.accountId))}${fact('To', accountName(state, t.toAccountId))}`
        : html`${fact('Category', cat?.name || 'Uncategorised')}${fact(t.type === 'income' ? 'Into' : 'Paid with', accountName(state, t.accountId))}`}
      ${fact('How', t.method)}
      ${fact('Instalments', instalmentLine(state, t, today))}
      ${t.fee ? fact(t.type === 'transfer' ? 'Transfer fee' : 'Fee or interest', formatRM(t.fee)) : ''}
      ${fact('Savings goal', goal?.name)}
      ${fact('Tax relief', t.taxRelief ? TAX_RELIEFS[t.taxRelief]?.label : '')}
      ${fact('Repeating item', repeat?.name)}
      ${fact('Note', t.note)}
    </dl>`;
}

/** Open the view for entry `id`. `onEdit(id)` opens the editor. */
export function openTxView(ctx, id, onEdit) {
  openSheet({
    title: 'Entry',
    render: () => {
      const t = byId(ctx.state.transactions, id);
      if (!t) return html`<p class="muted">This entry was deleted.</p>`;
      const cat = categoryOf(ctx.state, t.categoryId);
      return html`
        <div class="acct-head">
          ${t.type === 'transfer' ? '' : badge(cat?.name, cat?.color, 'lg')}
          <div>
            <p class="label">${txTitle(ctx.state, t)}</p>
            ${amountLine(t)}
          </div>
        </div>
        ${details(ctx.state, t, ctx.today)}
        ${t.receipts?.length ? html`
          <h3>Receipt${t.receipts.length > 1 ? 's' : ''}</h3>
          <div class="receipt-stack">${t.receipts.map((r) => html`<a class="receipt-link" target="_blank" rel="noopener"><img class="receipt-full" alt="Receipt photo" data-receipt="${r}"></a>`)}</div>
          <p class="hint">Tap a receipt to open it full size.</p>` : ''}
        <button class="btn primary wide" type="button" data-act="edit">Edit</button>`;
    },
    after: (el) => {
      el.querySelectorAll('img[data-receipt]').forEach(async (img) => {
        const url = await receiptUrl(img.dataset.receipt);
        if (!url) return;
        img.src = url;
        img.closest('a')?.setAttribute('href', url);
      });
    },
    on: {
      edit: (api) => { api.close(); onEdit(id); },
    },
  });
}
