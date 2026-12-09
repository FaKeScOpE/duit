import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, parseAmount, formatRM, periodOf, shiftPeriod, isDateStr, dueLabel } from '../js/money.js';
import { emptyState } from '../js/defaults.js';
import { balances, periodSummary, paylaterSchedule, splitInstalments, upcoming, budgetStatus, netWorth, cumulativeSpend, goalStatus, debtStatus, filterTransactions, nextBillDate, accountUsage, accountFigure, accountInfo, openingForCurrent } from '../js/model.js';
import { saveTransaction, saveRecurring, autoPostDue, saveBudget, saveAccount, removeAccount, removeCategory, addDebtPayment, saveDebt, updateSettings, saveGoal, addGoalEntry } from '../js/actions.js';

const TODAY = '2026-12-09';

function withTx(state, list) {
  return list.reduce((s, t) => {
    const r = saveTransaction(s, t);
    assert.equal(r.error, null, `unexpected error for ${JSON.stringify(t)}: ${r.error}`);
    return r.state;
  }, state);
}

const spend = (amount, extra = {}) => ({ type: 'expense', amount, accountId: 'acc-cash', categoryId: 'c-food', date: TODAY, ...extra });

test('parseAmount reads ringgit text into sen and rejects junk', () => {
  assert.equal(parseAmount('12'), 1200);
  assert.equal(parseAmount('RM 1,234.5'), 123450);
  assert.equal(parseAmount('0.05'), 5);
  assert.equal(parseAmount('.5'), 50);
  assert.equal(parseAmount('12.345'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount(''), null);
});

test('formatRM shows sign and thousands', () => {
  assert.equal(formatRM(123456), 'RM 1,234.56');
  assert.equal(formatRM(-500), '−RM 5.00');
  assert.equal(formatRM(500, { sign: true }), '+RM 5.00');
});

test('addMonths keeps the anchor day across short months', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-02-28', 1, 31), '2026-03-31');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2026-01-15', -2), '2025-11-15');
});

test('isDateStr rejects impossible dates', () => {
  assert.equal(isDateStr('2026-02-30'), false);
  assert.equal(isDateStr('2026-12-09'), true);
  assert.equal(isDateStr('9/12/2026'), false);
});

test('dueLabel describes distance from today', () => {
  assert.equal(dueLabel(TODAY, TODAY), 'Due today');
  assert.equal(dueLabel('2026-12-12', TODAY), 'In 3 days');
  assert.equal(dueLabel('2026-12-07', TODAY), '2 days late');
});

test('periodOf supports calendar months and payday cycles', () => {
  assert.deepEqual([periodOf(TODAY).start, periodOf(TODAY).end], ['2026-12-01', '2026-12-31']);
  const payday = periodOf(TODAY, 25);
  assert.deepEqual([payday.start, payday.end], ['2026-11-25', '2026-12-24']);
  const next = shiftPeriod(payday, 1);
  assert.deepEqual([next.start, next.end], ['2026-12-25', '2027-01-24']);
  assert.equal(periodOf('2026-12-31', 25).start, '2026-12-25');
});

test('balances apply expenses, income, transfers and fees', () => {
  const s = withTx(emptyState(), [
    { type: 'income', amount: 500000, accountId: 'acc-mbb', categoryId: 'i-salary', date: TODAY },
    { type: 'transfer', amount: 10000, fee: 10, accountId: 'acc-mbb', toAccountId: 'acc-tng', date: TODAY },
    spend(2500, { accountId: 'acc-tng' }),
    spend(30000, { accountId: 'acc-uob', categoryId: 'c-shop' }),
  ]);
  const bal = balances(s);
  assert.equal(bal.get('acc-mbb'), 500000 - 10010);
  assert.equal(bal.get('acc-tng'), 7500);
  assert.equal(bal.get('acc-uob'), -30000);
  const nw = netWorth(s);
  assert.equal(nw.liabilities, 30000);
  assert.equal(nw.net, 500000 - 10 - 2500 - 30000);
});

test('periodSummary ignores transfers but counts their fees as spending', () => {
  const s = withTx(emptyState(), [
    { type: 'income', amount: 400000, accountId: 'acc-pbb', categoryId: 'i-salary', date: TODAY },
    { type: 'transfer', amount: 50000, fee: 50, accountId: 'acc-pbb', toAccountId: 'acc-uob', date: TODAY },
    spend(1200, { method: 'DuitNow QR' }),
    spend(800, { date: '2026-11-30' }),
  ]);
  const sum = periodSummary(s, periodOf(TODAY));
  assert.equal(sum.income, 400000);
  assert.equal(sum.expense, 1250);
  assert.equal(sum.byCategory.find((c) => c.id === 'c-fees').amount, 50);
  assert.equal(sum.byMethod[0].id, 'DuitNow QR');
  assert.equal(sum.largest.amount, 1200);
  const curve = cumulativeSpend(s, periodOf(TODAY));
  assert.equal(curve.length, 31);
  assert.equal(curve[30], 1250);
});

test('splitInstalments puts rounding in the last payment', () => {
  assert.deepEqual(splitInstalments(10000, 3), [3333, 3333, 3334]);
  assert.equal(splitInstalments(10000, 3).reduce((a, b) => a + b), 10000);
});

test('pay later purchases make a schedule that repayments clear oldest first', () => {
  let s = emptyState();
  s = saveAccount(s, { ...s.accounts.find((a) => a.id === 'acc-spl'), dueDay: 10, limit: 200000 }).state;
  s = withTx(s, [
    spend(30000, { accountId: 'acc-spl', categoryId: 'c-shop', date: '2026-11-20', note: 'Air fryer', instalments: { count: 3, firstDue: '2026-12-10' } }),
    spend(5000, { accountId: 'acc-spl', categoryId: 'c-shop', date: '2026-12-02', note: 'Phone case' }),
    { type: 'transfer', amount: 12000, accountId: 'acc-mbb', toAccountId: 'acc-spl', date: '2026-12-05' },
  ]);
  const account = s.accounts.find((a) => a.id === 'acc-spl');
  assert.equal(nextBillDate(account, '2026-12-02'), '2027-01-10');
  const rows = paylaterSchedule(s, account, TODAY);
  assert.deepEqual(rows.map((r) => [r.due, r.amount, r.remaining]), [
    ['2026-12-10', 10000, 0],
    ['2027-01-10', 10000, 8000],
    ['2027-01-10', 5000, 5000],
    ['2027-02-10', 10000, 10000],
  ]);
  const soon = upcoming(s, TODAY, 40);
  const group = soon.find((i) => i.kind === 'paylater');
  assert.equal(group.date, '2027-01-10');
  assert.equal(group.amount, 13000);
  assert.equal(group.count, 2);
});

test('instalments on a 31st due day stay on month ends after February', () => {
  let s = emptyState();
  s = saveAccount(s, { ...s.accounts.find((a) => a.id === 'acc-spl'), dueDay: 31 }).state;
  s = withTx(s, [spend(40000, { accountId: 'acc-spl', categoryId: 'c-shop', date: '2027-01-15', instalments: { count: 4, firstDue: '2027-02-28', anchorDay: 31 } })]);
  const rows = paylaterSchedule(s, s.accounts.find((a) => a.id === 'acc-spl'), '2027-01-15');
  assert.deepEqual(rows.map((r) => r.due), ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
});

test('an overpaid card counts toward what you have', () => {
  const s = withTx(emptyState(), [{ type: 'transfer', amount: 5000, accountId: 'acc-mbb', toAccountId: 'acc-uob', date: TODAY }]);
  assert.deepEqual(netWorth(s), { assets: 0, liabilities: 0, net: 0 });
});

test('Atome limit, UOB monthly use and payments between them stay linked', () => {
  let s = emptyState();
  const atome = () => s.accounts.find((a) => a.id === 'acc-atome');
  const uob = () => s.accounts.find((a) => a.id === 'acc-uob');
  // Limit RM 2,820 with RM 669.70 available right now.
  s = saveAccount(s, { ...atome(), limit: 282000, display: 'available', opening: openingForCurrent(s, atome(), -(282000 - 66970)) }).state;
  const view = (a) => accountFigure(a, accountInfo(a, balances(s).get(a.id)), accountUsage(s, a.id, periodOf(TODAY)));
  assert.deepEqual(view(atome()), { amount: 66970, caption: 'available' });

  s = withTx(s, [spend(10000, { accountId: 'acc-atome', categoryId: 'c-shop' })]);
  assert.equal(view(atome()).amount, 56970); // spending lowers what is left

  s = withTx(s, [{ type: 'transfer', amount: 20000, accountId: 'acc-uob', toAccountId: 'acc-atome', date: TODAY }]);
  assert.equal(view(atome()).amount, 76970); // paying Atome frees up its limit
  assert.deepEqual(view(uob()), { amount: 20000, caption: 'used this month' }); // and counts as UOB use

  s = withTx(s, [spend(4500, { accountId: 'acc-uob', categoryId: 'c-food', date: '2026-11-30' })]);
  assert.equal(view(uob()).amount, 20000); // last month's use does not carry over

  s = saveAccount(s, { ...atome(), limit: 350000 }).state; // Atome raises the limit
  assert.equal(view(atome()).amount, 350000 - 205030); // owed stays RM 2,050.30; the new room is all available
});

test('setting a balance "right now" keeps entries already recorded', () => {
  let s = withTx(emptyState(), [spend(2000, { accountId: 'acc-tng' })]);
  const tng = s.accounts.find((a) => a.id === 'acc-tng');
  s = saveAccount(s, { ...tng, opening: openingForCurrent(s, tng, 15000) }).state;
  assert.equal(balances(s).get('acc-tng'), 15000);
});

test('a pay later current bill uses its own due date', () => {
  let s = emptyState();
  s = saveAccount(s, { ...s.accounts.find((a) => a.id === 'acc-spl'), opening: -25000, openingDue: '2026-12-10', dueDay: 10 }).state;
  const rows = paylaterSchedule(s, s.accounts.find((a) => a.id === 'acc-spl'), TODAY);
  assert.deepEqual(rows.map((r) => [r.due, r.amount, r.label]), [['2026-12-10', 25000, 'Current bill']]);
  assert.ok(saveAccount(s, { ...s.accounts.find((a) => a.id === 'acc-atome'), display: 'available', limit: 0 }).error);
});

test('a late instalment is flagged', () => {
  const s = withTx(emptyState(), [
    spend(9000, { accountId: 'acc-atome', categoryId: 'c-shop', date: '2026-10-01', instalments: { count: 3, firstDue: '2026-10-01' } }),
  ]);
  const rows = paylaterSchedule(s, s.accounts.find((a) => a.id === 'acc-atome'), TODAY);
  assert.equal(rows.filter((r) => r.late).length, 3);
});

test('instalments are refused on non pay later accounts', () => {
  const r = saveTransaction(emptyState(), spend(1000, { instalments: { count: 3, firstDue: TODAY } }));
  assert.match(r.error, /pay later/);
});

test('validation rejects bad input and leaves state untouched', () => {
  const s = emptyState();
  assert.ok(saveTransaction(s, spend(0)).error);
  assert.ok(saveTransaction(s, spend(100, { date: '2026-02-31' })).error);
  assert.ok(saveTransaction(s, spend(100, { categoryId: 'i-salary' })).error);
  assert.ok(saveTransaction(s, { type: 'transfer', amount: 100, accountId: 'acc-mbb', toAccountId: 'acc-mbb', date: TODAY }).error);
  assert.equal(s.transactions.length, 0);
});

test('saving never mutates the previous state', () => {
  const s = emptyState();
  const frozen = JSON.stringify(s);
  saveTransaction(s, spend(100));
  saveBudget(s, { categoryId: 'c-food', limit: 50000 });
  assert.equal(JSON.stringify(s), frozen);
});

test('auto-post recurring items catch up to today', () => {
  let s = saveRecurring(emptyState(), { name: 'Unifi', type: 'expense', amount: 12900, accountId: 'acc-mbb', categoryId: 'c-phone', freq: 'monthly', nextDate: '2026-10-15', autoPost: true }).state;
  const r = autoPostDue(s, TODAY);
  assert.equal(r.posted, 2);
  assert.equal(r.state.transactions.length, 2);
  assert.equal(r.state.recurring[0].nextDate, '2026-12-15');
  s = r.state;
  assert.equal(upcoming(s, TODAY).find((i) => i.kind === 'recurring').date, '2026-12-15');
});

test('budgets report spend, warnings and overruns', () => {
  let s = saveBudget(emptyState(), { categoryId: 'c-food', limit: 10000 }).state;
  s = saveBudget(s, { categoryId: '', limit: 20000 }).state;
  s = withTx(s, [spend(8500), spend(15000, { categoryId: 'c-shop' })]);
  const [food, overall] = budgetStatus(s, periodOf(TODAY), TODAY);
  assert.equal(food.status, 'warn');
  assert.equal(overall.status, 'over');
  assert.equal(overall.left, -3500);
});

test('accounts and categories with history are archived, not deleted', () => {
  const s = withTx(emptyState(), [spend(100)]);
  const acc = removeAccount(s, 'acc-cash');
  assert.equal(acc.archived, true);
  assert.equal(acc.state.accounts.find((a) => a.id === 'acc-cash').archived, true);
  const unused = removeAccount(s, 'acc-tng');
  assert.equal(unused.state.accounts.some((a) => a.id === 'acc-tng'), false);
  assert.equal(removeCategory(s, 'c-food').archived, true);
});

test('debts and goals track progress', () => {
  let s = saveDebt(emptyState(), { person: 'Aiman', direction: 'lent', amount: 10000, date: TODAY }).state;
  s = addDebtPayment(s, s.debts[0].id, { amount: 4000, date: TODAY }).state;
  assert.deepEqual(debtStatus(s.debts[0]), { paid: 4000, remaining: 6000, settled: false, pct: 40 });
  s = saveGoal(s, { name: 'Emergency fund', target: 600000, targetDate: '2027-06-09' }).state;
  s = addGoalEntry(s, s.goals[0].id, { amount: 100000, date: TODAY }).state;
  const g = goalStatus(s.goals[0], TODAY);
  assert.equal(g.left, 500000);
  assert.equal(g.pct, 17);
  assert.ok(g.perMonth >= 83334 && g.perMonth <= 100000);
});

test('filterTransactions searches notes, categories and amounts', () => {
  const s = withTx(emptyState(), [spend(1250, { note: 'Nasi lemak' }), spend(4000, { categoryId: 'c-trans', note: 'Grab' })]);
  assert.equal(filterTransactions(s, { q: 'nasi' }).length, 1);
  assert.equal(filterTransactions(s, { q: 'transport' }).length, 1);
  assert.equal(filterTransactions(s, { q: '40.00' }).length, 1);
  assert.equal(filterTransactions(s, { categoryId: 'c-food' }).length, 1);
});

test('settings reject a month start past the 28th', () => {
  assert.ok(updateSettings(emptyState(), { periodStartDay: 31 }).error);
  assert.equal(updateSettings(emptyState(), { periodStartDay: 25 }).state.settings.periodStartDay, 25);
});
