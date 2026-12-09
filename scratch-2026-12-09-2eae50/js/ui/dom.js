// Safe HTML building, bottom sheets, toasts and confirms.

class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Mark a string as already-safe markup (only for markup we built ourselves). */
export const raw = (s) => new Safe(String(s));

function part(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

/** Tagged template: every interpolated value is escaped unless it is Safe. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Safe(out);
}

export function mount(el, safe) {
  el.innerHTML = part(safe);
}

// ---------- bottom sheets ----------

const CLOSE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/**
 * Open a modal sheet. `render(api)` returns its body; `on` maps data-act names to handlers;
 * `after(el, api)` runs after each render to bind inputs. Returns the api.
 */
export function openSheet({ title, render, on = {}, after, onClose }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  const api = { el: dlg, close: () => dlg.close(), rerender, title };

  function rerender() {
    const body = dlg.querySelector('.sheet-body');
    const scroll = body ? body.scrollTop : 0;
    mount(dlg, html`
      <div class="sheet-head">
        <h2>${api.title}</h2>
        <button class="icon-btn" type="button" data-act="close" aria-label="Close">${raw(CLOSE_ICON)}</button>
      </div>
      <div class="sheet-body">${render(api)}</div>`);
    dlg.querySelector('.sheet-body').scrollTop = scroll;
    after?.(dlg, api);
  }

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) { api.close(); return; }
    const el = e.target.closest('[data-act]');
    if (!el || !dlg.contains(el) || el.disabled) return;
    const fn = el.dataset.act === 'close' ? api.close : on[el.dataset.act];
    if (fn) { e.preventDefault(); fn(api, el.dataset, el); }
  });
  // Pressing Return in a form must never reload the page; sheets save through their buttons.
  dlg.addEventListener('submit', (e) => e.preventDefault());
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  document.body.append(dlg);
  rerender();
  dlg.showModal();
  return api;
}

/** Ask a yes/no question in a small sheet. Resolves true when confirmed. */
export function confirmSheet({ title, message, confirm = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet({
      title,
      render: () => html`
        <p class="lead">${message}</p>
        <div class="row-btns">
          <button class="btn ghost" type="button" data-act="close">Cancel</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-act="yes">${confirm}</button>
        </div>`,
      on: { yes: (api) => { answered = true; api.close(); } },
      onClose: () => resolve(answered),
    });
  });
}

// ---------- toast ----------

let toastTimer = null;

/** Short message at the bottom. Optional action, e.g. { label: 'Undo', run }. */
export function toast(message, action = null, ms = 4500) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  // A toast opened while a sheet is up must sit in the sheet's top layer to stay visible.
  const host = document.querySelector('dialog[open]') || document.body;
  if (el.parentElement !== host) host.append(el);
  mount(el, html`<span>${message}</span>${action ? html`<button type="button">${action.label}</button>` : ''}`);
  if (action) {
    el.querySelector('button').onclick = () => { action.run(); el.classList.remove('show'); };
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- form helpers ----------

/** Read named fields from a container into a plain object of strings and booleans. */
export function readFields(root) {
  const out = {};
  root.querySelectorAll('[name]').forEach((f) => {
    out[f.name] = f.type === 'checkbox' ? f.checked : f.value;
  });
  return out;
}

export function showError(root, message) {
  const el = root.querySelector('.form-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
  if (message) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
