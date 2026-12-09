// State transitions. Every function takes the state and returns { state, error }.
// Nothing here mutates its input: each change builds new arrays and objects.
import { ACCOUNT_TYPES, DISPLAY_MODES, FREQUENCIES, REMINDER_REPEATS, TAX_RELIEFS } from './defaults.js';
import { addDays, addMonths, isDateStr, newId, parseDate } from './money.js';
import { byId } from './model.js';

const TX_TYPES = ['expense', 'income', 'transfer'];
const MAX_INSTALMENTS = 60;
const MAX_RECEIPTS = 6;
const MAX_OPENING_BILLS = 24;
const AUTO_POST_LIMIT = 120; // safety stop for a recurring item left untouched for years

const ok = (state, extra = {}) => ({ state, error: null, ...extra });
const fail = (state, error) => ({ state, error });
const isSen = (v) => Number.isInteger(v) && v >= 0;
const isPositiveSen = (v) => Number.isInteger(v) && v > 0;
const cleanText = (s, max = 140) => String(s ?? '').trim().slice(0, max);
const nowStamp = () => new Date().toISOString();

const replaceOrAdd = (list, item) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
const without = (list, id) => list.filter((x) => x.id !== id);

// ---------- transactions ----------

export function validateTransaction(state, t) {
  if (!TX_TYPES.includes(t.type)) return 'Choose money in, money out or transfer.';
  if (!isPositiveSen(t.amount)) return 'Enter an amount above RM 0.';
  if (t.fee != null && !isSen(t.fee)) return 'The fee must be RM 0 or more.';
  if (!isDateStr(t.date)) return 'Pick a valid date.';
  const account = byId(state.accounts, t.accountId);
  if (!account) return 'Choose an account.';
  if (t.type === 'transfer') {
    if (!byId(state.accounts, t.toAccountId)) return 'Choose where the money goes.';
    if (t.toAccountId === t.accountId) return 'Pick two different accounts.';
    return null;
  }
  const category = byId(state.categories, t.categoryId);
  if (!category || category.kind !== t.type) return 'Choose a category.';
  if (t.taxRelief && (t.type !== 'expense' || !TAX_RELIEFS[t.taxRelief])) return 'Tax relief only applies to money out.';
  if (t.instalments) {
    if (t.type !== 'expense' || account.type !== 'paylater') return 'Instalments only apply to pay later purchases.';
    const { count, firstDue } = t.instalments;
    if (!Number.isInteger(count) || count < 1 || count > MAX_INSTALMENTS) return `Instalments must be 1 to ${MAX_INSTALMENTS}.`;
    if (!isDateStr(firstDue)) return 'Pick the first payment date.';
  }
  return null;
}

function normaliseTransaction(input) {
  const t = {
    id: input.id || newId(),
    type: input.type,
    amount: input.amount,
    fee: input.fee || 0,
    date: input.date,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : '',
    categoryId: input.type === 'transfer' ? '' : input.categoryId,
    method: cleanText(input.method, 30),
    note: cleanText(input.note),
    createdAt: input.createdAt || nowStamp(),
  };
  if (input.recurringId) t.recurringId = input.recurringId;
  if (input.goalId && input.type !== 'income') t.goalId = String(input.goalId);
  if (input.taxRelief && input.type === 'expense' && TAX_RELIEFS[input.taxRelief]) t.taxRelief = input.taxRelief;
  const receipts = Array.isArray(input.receipts) ? input.receipts.filter((r) => typeof r === 'string' && r).slice(0, MAX_RECEIPTS) : [];
  if (receipts.length) t.receipts = receipts;
  if (input.instalments && input.type === 'expense') {
    t.instalments = { count: input.instalments.count, firstDue: input.instalments.firstDue };
    const anchor = input.instalments.anchorDay;
    if (Number.isInteger(anchor) && anchor >= 1 && anchor <= 31) t.instalments.anchorDay = anchor;
  }
  return t;
}

export function saveTransaction(state, input) {
  const t = normaliseTransaction(input);
  if (t.goalId && !byId(state.goals || [], t.goalId)) delete t.goalId;
  const error = validateTransaction(state, t);
  if (error) return fail(state, error);
  return ok({ ...state, transactions: replaceOrAdd(state.transactions, t) }, { id: t.id });
}

export function deleteTransaction(state, id) {
  return ok({ ...state, transactions: without(state.transactions, id) });
}

// ---------- accounts and categories ----------

export function saveAccount(state, input) {
  const name = cleanText(input.name, 40);
  if (!name) return fail(state, 'Give the account a name.');
  if (!ACCOUNT_TYPES[input.type]) return fail(state, 'Choose an account type.');
  if (!Number.isInteger(input.opening)) return fail(state, 'Enter a valid starting balance.');
  const liability = ACCOUNT_TYPES[input.type].liability;
  const dueDay = liability ? Number(input.dueDay) || 0 : 0;
  if (!Number.isInteger(dueDay) || dueDay < 0 || dueDay > 31) return fail(state, 'Due day must be 1 to 31.');
  const limit = liability ? input.limit || 0 : 0;
  if (!isSen(limit)) return fail(state, 'Enter a valid limit.');
  const display = liability ? (DISPLAY_MODES[input.display] ? input.display : 'owed') : '';
  if (display === 'available' && !limit) return fail(state, 'Enter the spending limit so the app can show what is left.');
  const openingDue = input.type === 'paylater' ? input.openingDue || '' : '';
  if (openingDue && !isDateStr(openingDue)) return fail(state, 'Pick a valid date for the current bill.');
  const bills = input.type === 'paylater' && Array.isArray(input.openingBills) ? input.openingBills : [];
  if (bills.length > MAX_OPENING_BILLS) return fail(state, `Up to ${MAX_OPENING_BILLS} earlier bills.`);
  for (const b of bills) {
    if (!isDateStr(b?.due)) return fail(state, 'Pick a due date for each bill.');
    if (!isPositiveSen(b.amount)) return fail(state, 'Each bill needs an amount above RM 0.');
  }
  const openingBills = [...bills].map((b) => ({ due: b.due, amount: b.amount })).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  // With a bill list, what you owed at the start is exactly their total.
  const opening = openingBills.length ? -openingBills.reduce((s, b) => s + b.amount, 0) : input.opening;
  const existing = byId(state.accounts, input.id);
  const account = { ...existing, id: input.id || newId(), name, type: input.type, color: input.color || '#868e96', opening, limit, dueDay, display, openingDue, openingBills, archived: Boolean(input.archived) };
  return ok({ ...state, accounts: replaceOrAdd(state.accounts, account) }, { id: account.id });
}

/** Accounts with history are archived instead of deleted, so old records stay correct. */
export function removeAccount(state, id) {
  const used = state.transactions.some((t) => t.accountId === id || t.toAccountId === id) || state.recurring.some((r) => r.accountId === id || r.toAccountId === id);
  if (used) return ok({ ...state, accounts: state.accounts.map((a) => (a.id === id ? { ...a, archived: true } : a)) }, { archived: true });
  return ok({ ...state, accounts: without(state.accounts, id) }, { archived: false });
}

export function saveCategory(state, input) {
  const name = cleanText(input.name, 30);
  if (!name) return fail(state, 'Give the category a name.');
  if (!['expense', 'income'].includes(input.kind)) return fail(state, 'Choose spending or income.');
  const existing = byId(state.categories, input.id);
  const category = { ...existing, id: input.id || newId(), name, kind: input.kind, color: input.color || '#868e96', archived: Boolean(input.archived) };
  return ok({ ...state, categories: replaceOrAdd(state.categories, category) }, { id: category.id });
}

export function removeCategory(state, id) {
  const used = state.transactions.some((t) => t.categoryId === id) || state.recurring.some((r) => r.categoryId === id);
  const budgets = state.budgets.filter((b) => b.categoryId !== id);
  if (used) return ok({ ...state, budgets, categories: state.categories.map((c) => (c.id === id ? { ...c, archived: true } : c)) }, { archived: true });
  return ok({ ...state, budgets, categories: without(state.categories, id) }, { archived: false });
}

// ---------- budgets ----------

/** One monthly budget per category; categoryId '' is the overall spending budget. */
export function saveBudget(state, { categoryId = '', limit }) {
  if (!isPositiveSen(limit)) return fail(state, 'Enter a budget above RM 0.');
  if (categoryId && byId(state.categories, categoryId)?.kind !== 'expense') return fail(state, 'Choose a spending category.');
  const existing = state.budgets.find((b) => b.categoryId === categoryId);
  const budget = { id: existing?.id || newId(), categoryId, limit };
  return ok({ ...state, budgets: replaceOrAdd(state.budgets, budget) });
}

export function deleteBudget(state, id) {
  return ok({ ...state, budgets: without(state.budgets, id) });
}

// ---------- recurring bills and income ----------

export function nextOccurrence(r) {
  switch (r.freq) {
    case 'weekly': return addDays(r.nextDate, 7);
    case 'biweekly': return addDays(r.nextDate, 14);
    case 'quarterly': return addMonths(r.nextDate, 3, r.anchorDay);
    case 'yearly': return addMonths(r.nextDate, 12, r.anchorDay);
    default: return addMonths(r.nextDate, 1, r.anchorDay);
  }
}

export function saveRecurring(state, input) {
  const name = cleanText(input.name, 40);
  if (!name) return fail(state, 'Give it a name, like "Unifi" or "Salary".');
  if (!FREQUENCIES[input.freq]) return fail(state, 'Choose how often it repeats.');
  if (!isDateStr(input.nextDate)) return fail(state, 'Pick the next date.');
  const template = { type: input.type, amount: input.amount, accountId: input.accountId, toAccountId: input.toAccountId, categoryId: input.categoryId, date: input.nextDate };
  const error = validateTransaction(state, template);
  if (error) return fail(state, error);
  const existing = byId(state.recurring, input.id);
  const r = {
    id: input.id || newId(),
    name,
    type: input.type,
    amount: input.amount,
    accountId: input.accountId,
    toAccountId: input.type === 'transfer' ? input.toAccountId : '',
    categoryId: input.type === 'transfer' ? '' : input.categoryId,
    method: cleanText(input.method, 30),
    freq: input.freq,
    nextDate: input.nextDate,
    anchorDay: existing && existing.nextDate === input.nextDate ? existing.anchorDay : parseDate(input.nextDate).getDate(),
    autoPost: Boolean(input.autoPost),
    active: input.active !== false,
    goalId: input.type !== 'income' && byId(state.goals || [], input.goalId) ? input.goalId : '',
    taxRelief: input.type === 'expense' && TAX_RELIEFS[input.taxRelief] ? input.taxRelief : '',
  };
  return ok({ ...state, recurring: replaceOrAdd(state.recurring, r) }, { id: r.id });
}

export function deleteRecurring(state, id) {
  return ok({ ...state, recurring: without(state.recurring, id) });
}

/** Record this occurrence as a real transaction and move to the next date. */
export function postRecurring(state, id, overrides = {}) {
  const r = byId(state.recurring, id);
  if (!r) return fail(state, 'That item no longer exists.');
  const saved = saveTransaction(state, {
    type: r.type, amount: overrides.amount ?? r.amount, accountId: overrides.accountId ?? r.accountId,
    toAccountId: r.toAccountId, categoryId: r.categoryId, method: r.method, note: r.name,
    date: overrides.date ?? r.nextDate, recurringId: r.id, goalId: r.goalId, taxRelief: r.taxRelief,
  });
  if (saved.error) return saved;
  const next = { ...r, nextDate: nextOccurrence(r) };
  return ok({ ...saved.state, recurring: replaceOrAdd(saved.state.recurring, next) });
}

export function skipRecurring(state, id) {
  const r = byId(state.recurring, id);
  if (!r) return fail(state, 'That item no longer exists.');
  return ok({ ...state, recurring: replaceOrAdd(state.recurring, { ...r, nextDate: nextOccurrence(r) }) });
}

/** Post every auto-post item that has come due. Returns how many were recorded. */
export function autoPostDue(state, today) {
  let current = state;
  let posted = 0;
  for (const r of state.recurring) {
    if (!r.active || !r.autoPost) continue;
    for (let guard = 0; guard < AUTO_POST_LIMIT; guard += 1) {
      const live = byId(current.recurring, r.id);
      if (!live || live.nextDate > today) break;
      const result = postRecurring(current, r.id);
      if (result.error) break;
      current = result.state;
      posted += 1;
    }
  }
  return ok(current, { posted });
}

// ---------- savings goals ----------

export function saveGoal(state, input) {
  const name = cleanText(input.name, 40);
  if (!name) return fail(state, 'Give the goal a name.');
  if (!isPositiveSen(input.target)) return fail(state, 'Enter a target above RM 0.');
  if (input.targetDate && !isDateStr(input.targetDate)) return fail(state, 'Pick a valid target date.');
  const existing = byId(state.goals, input.id);
  if (input.monthly != null && !isSen(input.monthly)) return fail(state, 'The monthly amount must be RM 0 or more.');
  const goal = {
    id: input.id || newId(), name, target: input.target, targetDate: input.targetDate || '', color: input.color || '#1240e0',
    monthly: input.monthly || 0, keptWith: cleanText(input.keptWith, 60), entries: existing?.entries || [],
  };
  return ok({ ...state, goals: replaceOrAdd(state.goals, goal) }, { id: goal.id });
}

export function deleteGoal(state, id) {
  return ok({ ...state, goals: without(state.goals, id) });
}

/** amount is signed: positive adds savings, negative takes some out. */
export function addGoalEntry(state, goalId, { amount, date, note }) {
  const goal = byId(state.goals, goalId);
  if (!goal) return fail(state, 'That goal no longer exists.');
  if (!Number.isInteger(amount) || amount === 0) return fail(state, 'Enter an amount.');
  if (!isDateStr(date)) return fail(state, 'Pick a valid date.');
  const entry = { id: newId(), amount, date, note: cleanText(note) };
  return ok({ ...state, goals: replaceOrAdd(state.goals, { ...goal, entries: [...goal.entries, entry] }) });
}

export function deleteGoalEntry(state, goalId, entryId) {
  const goal = byId(state.goals, goalId);
  if (!goal) return fail(state, 'That goal no longer exists.');
  return ok({ ...state, goals: replaceOrAdd(state.goals, { ...goal, entries: without(goal.entries, entryId) }) });
}

// ---------- debts between you and other people ----------

export function saveDebt(state, input) {
  const person = cleanText(input.person, 40);
  if (!person) return fail(state, 'Who is it with?');
  if (!['lent', 'borrowed'].includes(input.direction)) return fail(state, 'Choose who owes whom.');
  if (!isPositiveSen(input.amount)) return fail(state, 'Enter an amount above RM 0.');
  if (!isDateStr(input.date)) return fail(state, 'Pick a valid date.');
  if (input.dueDate && !isDateStr(input.dueDate)) return fail(state, 'Pick a valid due date.');
  const existing = byId(state.debts, input.id);
  const debt = { id: input.id || newId(), person, direction: input.direction, amount: input.amount, date: input.date, dueDate: input.dueDate || '', note: cleanText(input.note), payments: existing?.payments || [] };
  return ok({ ...state, debts: replaceOrAdd(state.debts, debt) }, { id: debt.id });
}

export function deleteDebt(state, id) {
  return ok({ ...state, debts: without(state.debts, id) });
}

export function addDebtPayment(state, debtId, { amount, date }) {
  const debt = byId(state.debts, debtId);
  if (!debt) return fail(state, 'That record no longer exists.');
  if (!isPositiveSen(amount)) return fail(state, 'Enter an amount above RM 0.');
  if (!isDateStr(date)) return fail(state, 'Pick a valid date.');
  const payment = { id: newId(), amount, date };
  return ok({ ...state, debts: replaceOrAdd(state.debts, { ...debt, payments: [...debt.payments, payment] }) });
}

export function deleteDebtPayment(state, debtId, paymentId) {
  const debt = byId(state.debts, debtId);
  if (!debt) return fail(state, 'That record no longer exists.');
  return ok({ ...state, debts: replaceOrAdd(state.debts, { ...debt, payments: without(debt.payments, paymentId) }) });
}

// ---------- settings ----------

export function updateSettings(state, patch) {
  const settings = { ...state.settings, ...patch };
  const day = Number(settings.periodStartDay);
  if (!Number.isInteger(day) || day < 1 || day > 28) return fail(state, 'Month start must be day 1 to 28.');
  return ok({ ...state, settings });
}

// ---------- reminders (dates that are not payments) ----------

export function saveReminder(state, input) {
  const name = cleanText(input.name, 60);
  if (!name) return fail(state, 'Give the reminder a name.');
  if (!isDateStr(input.date)) return fail(state, 'Pick the date.');
  if (!REMINDER_REPEATS[input.repeat]) return fail(state, 'Choose how often it repeats.');
  const lead = Number(input.lead);
  if (!Number.isInteger(lead) || lead < 0 || lead > 365) return fail(state, 'Remind me between 0 and 365 days before.');
  const existing = byId(state.reminders || [], input.id);
  const r = {
    id: input.id || newId(), name, date: input.date, repeat: input.repeat, lead,
    note: cleanText(input.note, 200), done: false,
    anchorDay: existing && existing.date === input.date ? existing.anchorDay : parseDate(input.date).getDate(),
  };
  return ok({ ...state, reminders: replaceOrAdd(state.reminders || [], r) }, { id: r.id });
}

export function deleteReminder(state, id) {
  return ok({ ...state, reminders: without(state.reminders || [], id) });
}

/** Tick a reminder off: a repeating one moves to its next date, a one-off is marked done. */
export function completeReminder(state, id) {
  const r = byId(state.reminders || [], id);
  if (!r) return fail(state, 'That reminder no longer exists.');
  const next = r.repeat === 'yearly' ? { ...r, date: addMonths(r.date, 12, r.anchorDay) }
    : r.repeat === 'monthly' ? { ...r, date: addMonths(r.date, 1, r.anchorDay) }
      : { ...r, done: true };
  return ok({ ...state, reminders: replaceOrAdd(state.reminders, next) });
}
