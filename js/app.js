// App shell: routing, the shared context every screen receives, lock and startup.
import * as store from './store.js';
import { autoPostDue } from './actions.js';
import { removeUnused } from './receipts.js';
import { byId } from './model.js';
import { periodOf, shiftPeriod, todayStr } from './money.js';
import { mount, toast } from './ui/dom.js';
import { resetCharts } from './ui/charts.js';
import * as home from './views/home.js';
import * as activity from './views/activity.js';
import * as plan from './views/plan.js';
import * as reports from './views/reports.js';
import * as settings from './views/settings.js';
import { openTxSheet } from './views/txsheet.js';
import { openTxView } from './views/txview.js';
import { RELOCK_AFTER_MS, showLock } from './views/lock.js';

const VIEWS = { home, activity, plan, reports, settings };
const main = document.getElementById('main');

function parseRoute() {
  const [, name = 'home', sub = ''] = (location.hash || '#/home').split('/');
  return { name: VIEWS[name] ? name : 'home', sub };
}

function swapWithUndo(next, message) {
  const previous = store.get();
  store.replace(next);
  const after = store.getVersion();
  toast(message, {
    label: 'Undo',
    run: () => {
      // Undoing after another change would silently throw that change away too.
      if (store.getVersion() !== after) { toast('Too late to undo: something else changed since.'); return; }
      store.replace(previous);
    },
  });
}

const ctx = {
  get state() { return store.get(); },
  get today() { return todayStr(); },
  ui: { activity: activity.initialUi(), reportOffset: 0 },
  route: parseRoute(),
  currentPeriod() { return periodOf(this.today, this.state.settings.periodStartDay || 1); },
  periodAt(offset) { return shiftPeriod(this.currentPeriod(), offset); },
  render,
  go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  },
  notify: (message) => toast(message),
  openTx: (prefill = {}) => openTxSheet(ctx, { prefill }),
  editTx: (id) => {
    const tx = byId(store.get().transactions, id);
    if (tx) openTxSheet(ctx, { tx });
  },
  /** Tapping an entry shows it first; editing is a button inside. */
  viewTx: (id) => openTxView(ctx, id, ctx.editTx),
  commitWithUndo(result, message) {
    if (result.error) { toast(result.error); return; }
    swapWithUndo(result.state, message);
  },
  replaceWithUndo: swapWithUndo,
};

// Actions every screen understands, checked before the screen's own.
const GLOBAL_ACTIONS = {
  go: (c, { to }) => c.go(to),
  'edit-tx': (c, { id }) => c.viewTx(id),
};

function render() {
  const view = VIEWS[ctx.route.name];
  resetCharts();
  mount(main, view.render(ctx));
  view.after?.(main, ctx);
  document.querySelectorAll('.tabbar a').forEach((a) => {
    const on = a.dataset.route === ctx.route.name;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

main.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const fn = GLOBAL_ACTIONS[act] || VIEWS[ctx.route.name].on?.[act];
  if (!fn) return;
  e.preventDefault();
  fn(ctx, el.dataset, el);
});

window.addEventListener('hashchange', () => {
  ctx.route = parseRoute();
  render();
  window.scrollTo(0, 0);
});

document.getElementById('add-btn').addEventListener('click', () => ctx.openTx());

function catchUpRecurring() {
  const r = autoPostDue(store.get(), todayStr());
  if (r.posted) {
    store.replace(r.state);
    toast(`Recorded ${r.posted} repeating ${r.posted === 1 ? 'item' : 'items'} that came due`);
  }
}

// Lock again after a minute away, and refresh "today" if the date changed.
let hiddenAt = 0;
let shownDay = todayStr();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (store.get().settings.pinHash && Date.now() - hiddenAt > RELOCK_AFTER_MS) showLock();
  if (todayStr() !== shownDay) {
    shownDay = todayStr();
    catchUpRecurring();
    render();
  }
});

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is a bonus; the app works without it */ });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('A new version is ready', { label: 'Reload', run: () => location.reload() }, 15_000);
  });
}

function boot() {
  const loaded = store.load();
  store.setSaveErrorHandler(() => toast('Could not save. Your phone storage may be full.'));
  store.subscribe(() => render());
  if (loaded.unavailable) toast('This browser is blocking storage, so nothing will be saved. Turn off Private Browsing.', null, 10_000);
  if (loaded.damaged) toast('Saved data was damaged and set aside. Restore a backup in Settings.', null, 10_000);
  catchUpRecurring();
  render();
  if (store.get().settings.pinHash) showLock();
  store.requestPersistence();
  registerServiceWorker();
  // Photos of deleted entries are only cleared on the next start, so Undo can still bring them back.
  // Never on a fresh or damaged start: with no entries loaded, every photo would look unused.
  if (!loaded.fresh && !loaded.damaged && !loaded.unavailable && 'indexedDB' in window) removeUnused(store.get).catch(() => {});
}

boot();
