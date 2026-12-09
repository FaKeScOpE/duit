import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, TAX_RELIEFS } from '../js/defaults.js';
import { periodOf } from '../js/money.js';
import { periodSummary, goalStatus, upcoming, taxReliefTotals, cumulativeSpend } from '../js/model.js';
import { saveTransaction, saveGoal, saveRecurring, postRecurring, saveReminder, completeReminder } from '../js/actions.js';
import { makeBackup, parseBackup } from '../js/backup.js';

const TODAY = '2026-12-09';
const must = (r) => { assert.equal(r.error, null); return r; };

function tripGoal() {
  const s = emptyState();
  const r = must(saveGoal(s, { name: 'Europe trip', target: 1200000, targetDate: '2027-12-01', monthly: 100000, keptWith: "Wife's account" }));
  return { s: r.state, id: r.id };
}

test('money sent to a savings goal counts as saved, not spent', () => {
  let { s, id } = tripGoal();
  s = must(saveTransaction(s, { type: 'expense', amount: 100000, accountId: 'acc-mbb', categoryId: 'c-savings', date: TODAY, goalId: id })).state;
  s = must(saveTransaction(s, { type: 'expense', amount: 5000, accountId: 'acc-cash', categoryId: 'c-food', date: TODAY })).state;
  const sum = periodSummary(s, periodOf(TODAY));
  assert.equal(sum.expense, 5000);
  assert.equal(sum.saved, 100000);
  assert.equal(cumulativeSpend(s, periodOf(TODAY)).at(-1), 5000);
  const g = goalStatus(s.goals[0], TODAY, s);
  assert.equal(g.saved, 100000);
  assert.equal(g.shortBy, 0); // RM 1,000 x 12 months reaches RM 12,000
});

test('a monthly savings transfer tags each payment to the goal', () => {
  let { s, id } = tripGoal();
  const r = must(saveRecurring(s, { name: 'Trip fund to wife', type: 'expense', amount: 100000, accountId: 'acc-mbb', categoryId: 'c-savings', freq: 'monthly', nextDate: TODAY, goalId: id }));
  s = must(postRecurring(r.state, r.id)).state;
  s = must(postRecurring(s, r.id)).state;
  assert.equal(goalStatus(s.goals[0], TODAY, s).saved, 200000);
  assert.equal(s.recurring[0].nextDate, '2027-02-09');
});

test('a monthly plan that falls short says by how much', () => {
  const s = must(saveGoal(emptyState(), { name: 'Trip', target: 1200000, targetDate: '2027-06-09', monthly: 100000 })).state;
  const g = goalStatus(s.goals[0], TODAY, s);
  assert.equal(g.months, 6);
  assert.equal(g.shortBy, 600000);
});

test('reminders show inside their lead time and repeat yearly', () => {
  let s = must(saveReminder(emptyState(), { name: 'Road tax renewal', date: '2026-12-20', repeat: 'yearly', lead: 14 })).state;
  s = must(saveReminder(s, { name: 'Passport expires', date: '2027-09-01', repeat: 'none', lead: 180 })).state;
  const due = upcoming(s, TODAY, 30).filter((i) => i.kind === 'reminder');
  assert.equal(due.length, 1);
  s = must(completeReminder(s, s.reminders[0].id)).state;
  assert.equal(s.reminders[0].date, '2027-12-20');
  assert.ok(saveReminder(s, { name: 'x', date: TODAY, repeat: 'weekly', lead: 1 }).error);
});

test('tax relief totals per year, with receipts counted', () => {
  let s = emptyState();
  s = must(saveTransaction(s, { type: 'expense', amount: 300000, accountId: 'acc-mbb', categoryId: 'c-shop', date: '2026-03-01', taxRelief: 'lifestyle', receipts: ['r1'] })).state;
  s = must(saveTransaction(s, { type: 'expense', amount: 20000, accountId: 'acc-mbb', categoryId: 'c-health', date: '2025-03-01', taxRelief: 'medical' })).state;
  const rows = taxReliefTotals(s, 2026, TAX_RELIEFS);
  assert.deepEqual(rows.map((r) => [r.key, r.amount, r.cap, r.withReceipt]), [['lifestyle', 300000, 250000, 1]]);
  assert.ok(saveTransaction(s, { type: 'income', amount: 1, accountId: 'acc-mbb', categoryId: 'i-salary', date: TODAY, taxRelief: 'lifestyle' }).state.transactions.at(-1).taxRelief == null);
});

test('older data gets the new categories once, and keeps receipts and reminders', () => {
  const old = emptyState();
  const legacy = { ...old, categories: old.categories.filter((c) => !['c-savings', 'c-insure', 'c-loan'].includes(c.id)), settings: { ...old.settings, catsAdded: undefined } };
  delete legacy.reminders;
  const restored = parseBackup(JSON.stringify(legacy)).state;
  assert.ok(restored.categories.some((c) => c.id === 'c-savings' && c.savings));
  // Deleting one later does not bring it back on the next load.
  const trimmed = { ...restored, categories: restored.categories.filter((c) => c.id !== 'c-loan') };
  assert.ok(!parseBackup(makeBackup(trimmed, TODAY)).state.categories.some((c) => c.id === 'c-loan'));
  const withReceipt = must(saveTransaction(restored, { type: 'expense', amount: 100, accountId: 'acc-cash', categoryId: 'c-food', date: TODAY, receipts: ['abc'] })).state;
  assert.deepEqual(parseBackup(makeBackup(withReceipt, TODAY)).state.transactions[0].receipts, ['abc']);
});

test('calendar file has reminders, bills and card due days with alerts', async () => {
  const { toICS } = await import('../js/backup.js');
  let s = must(saveReminder(emptyState(), { name: 'Passport expires', date: '2027-09-01', repeat: 'none', lead: 180 })).state;
  s = must(saveRecurring(s, { name: 'Mobile plan', type: 'expense', amount: 4800, accountId: 'acc-mbb', categoryId: 'c-phone', freq: 'monthly', nextDate: '2026-12-15' })).state;
  s = { ...s, accounts: s.accounts.map((a) => (a.id === 'acc-atome' ? { ...a, dueDay: 5 } : a)) };
  const ics = toICS(s, TODAY);
  assert.match(ics, /SUMMARY:Passport expires\r\n/);
  assert.match(ics, /TRIGGER:-P179DT15H/);
  assert.match(ics, /SUMMARY:Pay: Mobile plan RM 48\.00\r\nRRULE:FREQ=MONTHLY/);
  assert.match(ics, /SUMMARY:Atome Card payment due/);
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, 3);
});

test('a normal purchase tagged with a goal is spending, not saving', () => {
  let { s, id } = tripGoal();
  s = must(saveTransaction(s, { type: 'expense', amount: 250000, accountId: 'acc-uob', categoryId: 'c-travel', date: TODAY, goalId: id })).state;
  assert.equal(goalStatus(s.goals[0], TODAY, s).saved, 0);
  assert.equal(periodSummary(s, periodOf(TODAY)).expense, 250000);
});

test('calendar repeats on the 31st fall on the last day of short months', async () => {
  const { toICS } = await import('../js/backup.js');
  let s = must(saveRecurring(emptyState(), { name: 'Rent', type: 'expense', amount: 100000, accountId: 'acc-mbb', categoryId: 'c-home', freq: 'monthly', nextDate: '2026-12-31' })).state;
  const BS = String.fromCharCode(92); // a backslash, spelled out so it survives copy and paste
  s = must(saveReminder(s, { name: `A${BS}B; C`, date: '2027-01-01', repeat: 'none', lead: 0 })).state;
  const ics = toICS(s, TODAY);
  assert.match(ics, /RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1/);
  assert.ok(ics.includes(`SUMMARY:A${BS}${BS}B${BS}; C`));
});

test('Shopee PayLater with Jan, Feb, Mar bills: payments clear the oldest, new 0% purchases split on top', async () => {
  const { saveAccount } = await import('../js/actions.js');
  const { paylaterSchedule, accountInfo, balances } = await import('../js/model.js');
  let s = emptyState();
  const spl = () => s.accounts.find((a) => a.id === 'acc-spl');
  s = must(saveAccount(s, { ...spl(), dueDay: 10, openingBills: [
    { due: '2027-02-10', amount: 8000 }, { due: '2027-01-10', amount: 12000 }, { due: '2027-03-10', amount: 5000 },
  ] })).state;
  assert.equal(spl().opening, -25000);
  s = must(saveTransaction(s, { type: 'expense', amount: 30000, accountId: 'acc-spl', categoryId: 'c-shop', date: TODAY, instalments: { count: 3, firstDue: '2027-01-10' } })).state;
  s = must(saveTransaction(s, { type: 'transfer', amount: 15000, accountId: 'acc-mbb', toAccountId: 'acc-spl', date: TODAY })).state;
  const rows = paylaterSchedule(s, spl(), TODAY).map((r) => [r.due, r.label || 'Purchase', r.remaining]);
  assert.deepEqual(rows, [
    ['2027-01-10', 'Earlier bill', 0], ['2027-01-10', 'Purchase', 7000],
    ['2027-02-10', 'Earlier bill', 8000], ['2027-02-10', 'Purchase', 10000],
    ['2027-03-10', 'Earlier bill', 5000], ['2027-03-10', 'Purchase', 10000],
  ]);
  assert.equal(accountInfo(spl(), balances(s).get('acc-spl')).owed, 40000);
  assert.ok(saveAccount(s, { ...spl(), openingBills: [{ due: '2027-01-10', amount: 0 }] }).error);
});
