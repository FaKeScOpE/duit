// Settings: accounts, categories, month start, PIN, backups and data reset.
import { html, openSheet, readFields, showError, confirmSheet, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { ACCOUNT_TYPES, PALETTE, emptyState } from '../defaults.js';
import { formatDate, formatRM, parseAmount, senToInput } from '../money.js';
import { accountFigure, accountInfo, accountUsage, balances, byId, isLiability, openingForCurrent } from '../model.js';
import { removeCategory, saveAccount, saveCategory, updateSettings } from '../actions.js';
import { makeBackup, parseBackupFile, toCSV } from '../backup.js';
import { exportReceipts, importReceipts } from '../receipts.js';
import * as store from '../store.js';
import { badge, chips, formError, moneyField, textField } from './common.js';
import { openAccountForm } from './accounts.js';
import { setupPin, clearPin, pinSupported } from './lock.js';
import { buildSample } from '../sample.js';

// ---------- backups ----------

export async function shareOrDownload(filename, text, type) {
  const file = new File([text], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      // Sharing failed for another reason: fall through to a normal download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export async function exportBackup(ctx) {
  const stamp = new Date().toISOString();
  // Receipt photos go in the same file, so one backup brings everything back.
  let receipts = { map: null, missing: 0 };
  try {
    receipts = await exportReceipts(ctx.state);
  } catch {
    toast('Receipt photos could not be read, so this backup has your entries but not the photos.', null, 8000);
  }
  if (receipts.missing) toast(`${receipts.missing} receipt photo(s) could not be found and are not in this backup.`, null, 8000);
  const done = await shareOrDownload(`money-backup-${ctx.today}.json`, makeBackup(ctx.state, stamp, receipts.map), 'application/json');
  if (!done) return;
  store.apply(updateSettings(ctx.state, { lastBackupAt: `${ctx.today}T${stamp.slice(11)}` }));
  ctx.notify('Backup saved. Keep it in Files or iCloud Drive.');
}

async function exportCSV(ctx) {
  const done = await shareOrDownload(`money-entries-${ctx.today}.csv`, toCSV(ctx.state), 'text/csv');
  if (done) ctx.notify('Spreadsheet exported');
}

function importBackup(ctx) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const parsed = parseBackupFile(await file.text());
    if (parsed.error) { toast(parsed.error); return; }
    const count = parsed.state.transactions.length;
    const yes = await confirmSheet({ title: 'Restore this backup?', message: `It has ${count} entries. Everything currently in the app is replaced.`, confirm: 'Restore', danger: true });
    if (!yes) return;
    let photos = 0;
    try {
      photos = await importReceipts(parsed.receipts);
    } catch {
      toast('Your entries are back, but the receipt photos could not be saved. Your phone storage may be full.', null, 10_000);
    }
    ctx.replaceWithUndo(parsed.state, `Restored ${count} entries${photos ? ` and ${photos} receipts` : ''}`);
  });
  input.click();
}

// ---------- starting balances ----------

/** How each account is asked for: balance, what you owe, or (for limit-tracked cards) what is available. */
function askMode(a) {
  if (!isLiability(a)) return 'balance';
  return a.display === 'available' && a.limit ? 'available' : 'owed';
}

const ASK_LABEL = { balance: '', owed: ' (owed now)', available: ' (available now)' };

export function openOpeningSheet(ctx) {
  // Pay later accounts with a bill list are set from those bills, in the account's own screen.
  const billed = ctx.state.accounts.filter((a) => !a.archived && a.openingBills?.length);
  const accounts = ctx.state.accounts.filter((a) => !a.archived && !a.openingBills?.length);
  const bal = balances(ctx.state);
  const current = (a) => {
    const info = accountInfo(a, bal.get(a.id) || 0);
    const v = { balance: info.balance, owed: info.owed, available: info.available }[askMode(a)];
    return v ? senToInput(v) : '';
  };
  openSheet({
    title: 'Balances right now',
    render: () => html`
      <p class="lead">What is in each account right now, and what you owe on cards and pay later? Leave blank for zero. Entries you already recorded are kept.</p>
      <form class="form" novalidate>
        ${accounts.map((a) => moneyField({ name: a.id, label: `${a.name}${ASK_LABEL[askMode(a)]}`, value: current(a) }))}
        ${formError()}
        <button class="btn primary wide" type="button" data-act="save">Save balances</button>
      </form>
      ${billed.length ? html`<p class="hint">${billed.map((a) => a.name).join(', ')}: set from ${billed.length > 1 ? 'their' : 'its'} list of bills. Tap the account on Home, then Edit.</p>` : ''}
      <p class="hint">To enter a card as "available" instead of "owed", set its limit and choose "Limit left to spend" in the account's settings.</p>`,
    on: {
      save: (api) => {
        const f = readFields(api.el);
        let state = ctx.state;
        for (const a of accounts) {
          const v = f[a.id] ? parseAmount(f[a.id]) : 0;
          if (v == null) return showError(api.el, `Check the amount for ${a.name}.`);
          const mode = askMode(a);
          if (mode === 'available' && v > a.limit) return showError(api.el, `${a.name}: available can not be more than the RM ${(a.limit / 100).toFixed(2)} limit.`);
          const target = mode === 'available' ? -(a.limit - v) : mode === 'owed' ? -v : v;
          const live = state.accounts.find((x) => x.id === a.id);
          state = saveAccount(state, { ...live, opening: openingForCurrent(state, live, target) }).state;
        }
        store.apply(updateSettings(state, { onboarded: true }));
        api.close();
        ctx.notify('Balances saved');
      },
    },
  });
}

// ---------- categories ----------

function openCategoryForm(ctx, category = null, kind = 'expense') {
  let d = { name: category?.name || '', kind: category?.kind || kind, color: category?.color || PALETTE[0] };
  openSheet({
    title: category ? 'Edit category' : 'New category',
    render: () => html`
      <form class="form" novalidate>
        ${chips('kind', [{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }], d.kind)}
        ${textField({ name: 'name', label: 'Name', value: d.name })}
        <div class="field"><span>Colour</span><div class="swatches">${PALETTE.map((c) => html`<button type="button" class="swatch${c === d.color ? ' on' : ''}" style="--c:${c}" data-act="pick" data-field="color" data-value="${c}" aria-label="Colour ${c}"></button>`)}</div></div>
        ${formError()}
        <div class="row-btns">
          ${category ? html`<button class="btn ghost danger-text" type="button" data-act="remove">Remove</button>` : ''}
          <button class="btn primary grow" type="button" data-act="save">Save</button>
        </div>
      </form>`,
    on: {
      pick: (api, { field, value }) => { d = { ...d, ...readFields(api.el), [field]: value }; api.rerender(); },
      save: (api) => {
        d = { ...d, ...readFields(api.el) };
        const error = store.apply(saveCategory(ctx.state, { ...category, ...d }));
        if (error) return showError(api.el, error);
        api.close();
        ctx.notify('Category saved');
      },
      remove: (api) => {
        api.close();
        const r = removeCategory(ctx.state, category.id);
        ctx.commitWithUndo(r, r.archived ? `${category.name} hidden (it has entries)` : `${category.name} removed`);
      },
    },
  });
}

// ---------- screen ----------

export function render(ctx) {
  const s = ctx.state.settings;
  const bal = balances(ctx.state);
  const accounts = ctx.state.accounts;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  return html`
    <header class="top"><button class="icon-btn" type="button" data-act="go" data-to="#/home" aria-label="Back">${icon('left')}</button><h1>Settings</h1><span></span></header>
    ${standalone ? '' : html`<div class="banner accent"><p><b>Install on your iPhone:</b> in Safari tap Share, then <b>Add to Home Screen</b>. It then opens full screen and works offline.</p></div>`}
    <section class="card">
      <div class="card-head"><h2>Accounts</h2><span class="btn-pair"><button class="btn small ghost" type="button" data-act="opening">Balances</button><button class="btn small primary" type="button" data-act="add-account">Add</button></span></div>
      <div class="rows">${accounts.map((a) => {
        const fig = accountFigure(a, accountInfo(a, bal.get(a.id) || 0), accountUsage(ctx.state, a.id, ctx.currentPeriod()));
        return html`<button class="row${a.archived ? ' off' : ''}" type="button" data-act="edit-account" data-id="${a.id}">${badge(a.name, a.color)}<span class="row-main"><span class="row-title">${a.name}</span><span class="row-sub">${ACCOUNT_TYPES[a.type].label}${a.archived ? ' · hidden' : ''}${a.dueDay ? ` · due day ${a.dueDay}` : ''}</span></span><span class="amt-stack"><span class="amt">${formatRM(fig.amount)}</span>${fig.caption ? html`<small>${fig.caption}</small>` : ''}</span></button>`;
      })}</div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Categories</h2><button class="btn small primary" type="button" data-act="add-category">Add</button></div>
      ${['expense', 'income'].map((kind) => html`
        <h3>${kind === 'expense' ? 'Spending' : 'Income'}</h3>
        <div class="chips">${ctx.state.categories.filter((c) => c.kind === kind).map((c) => html`<button type="button" class="chip${c.archived ? ' off' : ''}" data-act="edit-category" data-id="${c.id}">${badge(c.name, c.color, 'xs')}${c.name}</button>`)}</div>`)}
    </section>
    <section class="card">
      <div class="card-head"><h2>Month starts on</h2></div>
      <p class="sub">Paid on the 25th? Start your month then, so budgets and reports follow your pay.</p>
      <select id="start-day" aria-label="Month start day">${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => html`<option value="${d}"${d === s.periodStartDay ? html` selected` : ''}>Day ${d}${d === 1 ? ' (calendar month)' : ''}</option>`)}</select>
    </section>
    <section class="card">
      <div class="card-head"><h2>PIN lock</h2></div>
      ${pinSupported() ? html`
        <p class="sub">${s.pinHash ? 'On. The app asks for your PIN when opened and after a minute away.' : 'Off. Add a 4 to 6 digit PIN so others cannot open the app on your phone.'}</p>
        <div class="row-btns">${s.pinHash ? html`<button class="btn" type="button" data-act="pin-set">Change PIN</button><button class="btn ghost danger-text" type="button" data-act="pin-off">Turn off</button>` : html`<button class="btn primary" type="button" data-act="pin-set">Set a PIN</button>`}</div>
      ` : html`<p class="sub">PIN lock needs the app to be opened over https.</p>`}
    </section>
    <section class="card">
      <div class="card-head"><h2>Backup</h2></div>
      <p class="sub">Your data is stored only on this phone, in this app. Save a backup to Files or iCloud Drive now and then, and before changing phones. ${s.lastBackupAt ? `Last backup: ${formatDate(s.lastBackupAt.slice(0, 10), { year: true })}.` : 'No backup yet.'}</p>
      <div class="row-btns multi">
        <button class="btn primary" type="button" data-act="backup">${icon('download', 18)}Back up now</button>
        <button class="btn" type="button" data-act="restore">${icon('upload', 18)}Restore</button>
        <button class="btn ghost" type="button" data-act="csv">Export spreadsheet (CSV)</button>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Data</h2></div>
      ${s.sample ? html`<p class="sub">You are viewing sample data.</p><button class="btn primary" type="button" data-act="clear-sample">Clear sample data and start fresh</button>`
        : ctx.state.transactions.length === 0 ? html`<p class="sub">Want to see how it looks with a few months of entries?</p><button class="btn" type="button" data-act="sample">Try with sample data</button>`
          : html`<button class="btn ghost danger-text" type="button" data-act="erase">Erase everything</button>`}
    </section>
    <p class="hint center">${ctx.state.transactions.length} entries · stored on this device</p>`;
}

export function after(root, ctx) {
  root.querySelector('#start-day').addEventListener('change', (e) => {
    const error = store.apply(updateSettings(ctx.state, { periodStartDay: Number(e.target.value) }));
    ctx.notify(error || 'Month start updated');
  });
}

export const on = {
  'add-account': (ctx) => openAccountForm(ctx, null),
  'edit-account': (ctx, { id }) => openAccountForm(ctx, byId(ctx.state.accounts, id)),
  opening: (ctx) => openOpeningSheet(ctx),
  'add-category': (ctx) => openCategoryForm(ctx),
  'edit-category': (ctx, { id }) => openCategoryForm(ctx, byId(ctx.state.categories, id)),
  'pin-set': (ctx) => setupPin(ctx),
  'pin-off': async (ctx) => {
    if (await confirmSheet({ title: 'Turn off PIN?', message: 'Anyone with your phone unlocked could open the app.', confirm: 'Turn off' })) clearPin(ctx);
  },
  backup: (ctx) => exportBackup(ctx),
  restore: (ctx) => importBackup(ctx),
  csv: (ctx) => exportCSV(ctx),
  sample: (ctx) => { store.replace(buildSample(ctx.today)); ctx.notify('Sample data loaded'); ctx.go('#/home'); },
  'clear-sample': (ctx) => { store.replace(emptyState()); ctx.notify('Cleared. Start by setting your balances.'); ctx.go('#/home'); },
  erase: async (ctx) => {
    const yes = await confirmSheet({ title: 'Erase everything?', message: 'All entries, accounts, budgets, goals and debts are deleted from this phone. Make a backup first if you might want them back.', confirm: 'Erase all', danger: true });
    if (!yes) return;
    ctx.replaceWithUndo(emptyState(), 'Everything erased');
  },
};
