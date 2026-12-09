// PIN lock. The PIN is stored only as a salted SHA-256 hash. It keeps casual eyes out;
// it does not encrypt the data, so someone with your unlocked phone and dev tools could still read it.
import { html, mount, openSheet, readFields, showError, confirmSheet } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { emptyState } from '../defaults.js';
import { updateSettings } from '../actions.js';
import * as store from '../store.js';
import { formError, textField } from './common.js';

const PIN_RE = /^\d{4,6}$/;
const MAX_TRIES = 5;
const COOLDOWN_MS = 30_000;
export const RELOCK_AFTER_MS = 60_000;

export const pinSupported = () => Boolean(globalThis.crypto?.subtle);

async function hashPin(pin, salt) {
  const bytes = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function setupPin(ctx) {
  openSheet({
    title: 'Set a PIN',
    render: () => html`
      <form class="form" novalidate>
        ${textField({ name: 'pin', label: 'New PIN (4 to 6 digits)', type: 'password', attrs: 'inputmode="numeric" maxlength="6" autocomplete="new-password"' })}
        ${textField({ name: 'again', label: 'Type it again', type: 'password', attrs: 'inputmode="numeric" maxlength="6" autocomplete="new-password"' })}
        ${formError()}
        <p class="hint">If you forget it, the only way back in is to reset the app and restore a backup.</p>
        <button class="btn primary wide" type="button" data-act="save">Save PIN</button>
      </form>`,
    on: {
      save: async (api) => {
        const { pin, again } = readFields(api.el);
        if (!PIN_RE.test(pin)) return showError(api.el, 'Use 4 to 6 digits.');
        if (pin !== again) return showError(api.el, 'The two PINs do not match.');
        const salt = randomSalt();
        store.apply(updateSettings(ctx.state, { pinSalt: salt, pinHash: await hashPin(pin, salt) }));
        api.close();
        ctx.notify('PIN saved');
      },
    },
  });
}

export function clearPin(ctx) {
  store.apply(updateSettings(ctx.state, { pinSalt: '', pinHash: '' }));
  ctx.notify('PIN turned off');
}

/** Cover the app until the right PIN is entered. Resolves when unlocked. */
export function showLock() {
  if (document.getElementById('lock')) return Promise.resolve();
  // Open sheets sit above everything else, so close them or they would show over the lock.
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.id = 'lock';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Enter PIN');
    document.body.append(el);
    document.body.classList.add('locked');
    let entry = '';
    let tries = 0;
    let blockedUntil = 0;
    let message = 'Enter your PIN';

    const draw = () => mount(el, html`
      <div class="lock-box">
        ${icon('lock', 32)}
        <p class="lock-msg" aria-live="polite">${message}</p>
        <div class="pin-dots" aria-hidden="true">${Array.from({ length: 6 }, (_, i) => html`<i class="${i < entry.length ? 'on' : ''}"></i>`)}</div>
        <div class="keypad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button type="button" data-key="${n}">${n}</button>`)}
          <button type="button" data-key="ok" class="small-key">OK</button>
          <button type="button" data-key="0">0</button>
          <button type="button" data-key="del" class="small-key" aria-label="Delete">⌫</button>
        </div>
        ${tries >= MAX_TRIES ? html`<button class="link" type="button" data-key="forgot">Forgot PIN?</button>` : ''}
      </div>`);

    async function check() {
      if (Date.now() < blockedUntil) return;
      const { pinHash, pinSalt } = store.get().settings;
      if ((await hashPin(entry, pinSalt)) === pinHash) {
        el.remove();
        document.body.classList.remove('locked');
        resolve();
        return;
      }
      tries += 1;
      entry = '';
      if (tries % MAX_TRIES === 0) {
        blockedUntil = Date.now() + COOLDOWN_MS;
        message = 'Too many tries. Wait 30 seconds.';
        setTimeout(() => { message = 'Enter your PIN'; draw(); }, COOLDOWN_MS);
      } else {
        message = 'Wrong PIN, try again';
      }
      draw();
    }

    async function forgot() {
      const yes = await confirmSheet({ title: 'Reset the app?', message: 'This erases all data on this phone and removes the PIN. You can then restore a backup from Settings.', confirm: 'Erase and reset', danger: true });
      if (!yes) return;
      store.replace(emptyState());
      el.remove();
      document.body.classList.remove('locked');
      resolve();
    }

    el.addEventListener('click', (e) => {
      const key = e.target.closest('[data-key]')?.dataset.key;
      if (!key) return;
      if (key === 'forgot') { forgot(); return; }
      if (key === 'del') entry = entry.slice(0, -1);
      else if (key === 'ok') { if (entry.length >= 4) check(); return; }
      else if (entry.length < 6) entry += key;
      draw();
      if (entry.length === 6) check();
    });
    // Typing works too, for anyone using a keyboard.
    el.tabIndex = -1;
    el.addEventListener('keydown', (e) => {
      if (/^\d$/.test(e.key) && entry.length < 6) entry += e.key;
      else if (e.key === 'Backspace') entry = entry.slice(0, -1);
      else if (e.key === 'Enter' && entry.length >= 4) { check(); return; }
      else return;
      draw();
      if (entry.length === 6) check();
    });
    draw();
    el.focus();
  });
}
