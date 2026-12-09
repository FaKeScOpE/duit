// Three months of made-up entries so the app can be explored before real use.
import { emptyState } from './defaults.js';
import { addDays, addMonths } from './money.js';
import { addDebtPayment, addGoalEntry, saveAccount, saveBudget, saveDebt, saveGoal, saveRecurring, saveTransaction, updateSettings } from './actions.js';

const must = (result) => {
  if (result.error) throw new Error(`Sample data: ${result.error}`);
  return result.state;
};

export function buildSample(today) {
  let s = emptyState();
  const tx = (t) => { s = must(saveTransaction(s, t)); };
  const set = (id, patch) => { s = must(saveAccount(s, { ...s.accounts.find((a) => a.id === id), ...patch })); };

  set('acc-cash', { opening: 15000 });
  set('acc-tng', { opening: 4500 });
  set('acc-pbb', { opening: 320000 });
  set('acc-mbb', { opening: 180000 });
  set('acc-uob', { opening: -42000, limit: 800000, dueDay: 18 });
  set('acc-spl', { limit: 150000, dueDay: 10 });
  set('acc-atome', { limit: 100000, dueDay: 5 });

  const meals = [['Nasi lemak', 650], ['Mamak dinner', 1880], ['Kopi', 520], ['Economy rice', 900], ['Chicken rice', 1150], ['Bubble tea', 1290]];
  for (let m = 2; m >= 0; m -= 1) {
    const start = addMonths(today, -m);
    const base = `${start.slice(0, 8)}01`;
    const day = (n) => addDays(base, n);
    const inPast = (d) => d <= today;
    const add = (t) => { if (inPast(t.date)) tx(t); };
    add({ type: 'income', amount: 520000, accountId: 'acc-mbb', categoryId: 'i-salary', date: addDays(base, -6), note: 'Salary' });
    add({ type: 'transfer', amount: 10000, accountId: 'acc-mbb', toAccountId: 'acc-tng', method: 'Transfer', date: day(1), note: 'TNG reload' });
    add({ type: 'expense', amount: 120000, accountId: 'acc-pbb', categoryId: 'c-home', method: 'Transfer', date: day(2), note: 'Rent' });
    add({ type: 'transfer', amount: 150000, accountId: 'acc-mbb', toAccountId: 'acc-pbb', method: 'Transfer', date: day(0), note: 'Top up for rent' });
    add({ type: 'expense', amount: 12900, accountId: 'acc-mbb', categoryId: 'c-phone', method: 'Auto-debit', date: day(14), note: 'Unifi' });
    add({ type: 'expense', amount: 6200 + m * 900, accountId: 'acc-pbb', categoryId: 'c-bills', method: 'FPX', date: day(19), note: 'TNB' });
    add({ type: 'expense', amount: 5490, accountId: 'acc-uob', categoryId: 'c-subs', method: 'Card', date: day(4), note: 'Netflix' });
    add({ type: 'expense', amount: 18000 + m * 2500, accountId: 'acc-pbb', categoryId: 'c-petrol', method: 'Card', date: day(7), note: 'Petrol' });
    add({ type: 'expense', amount: 21540 - m * 1200, accountId: 'acc-uob', categoryId: 'c-groc', method: 'Card', date: day(9), note: 'Lotus\'s' });
    add({ type: 'expense', amount: 2350, accountId: 'acc-tng', categoryId: 'c-trans', method: 'DuitNow QR', date: day(11), note: 'Grab' });
    for (let i = 0; i < 9; i += 1) {
      const [note, amount] = meals[(i + m) % meals.length];
      add({ type: 'expense', amount, accountId: i % 3 === 0 ? 'acc-cash' : 'acc-tng', categoryId: 'c-food', method: i % 3 === 0 ? '' : 'DuitNow QR', date: day(i * 3 + 1), note });
    }
    add({ type: 'transfer', amount: 42000, accountId: 'acc-mbb', toAccountId: 'acc-uob', method: 'Transfer', date: day(17), note: 'UOB card payment' });
  }
  tx({ type: 'expense', amount: 35900, accountId: 'acc-spl', categoryId: 'c-shop', date: addMonths(today, -1), note: 'Air fryer', instalments: { count: 3, firstDue: `${today.slice(0, 8)}10` } });
  tx({ type: 'expense', amount: 8900, accountId: 'acc-spl', categoryId: 'c-shop', date: addDays(today, -3), note: 'Phone case and cable' });
  tx({ type: 'expense', amount: 24000, accountId: 'acc-atome', categoryId: 'c-care', date: addDays(today, -12), note: 'Skincare set', instalments: { count: 3, firstDue: addDays(today, -12) } });
  tx({ type: 'transfer', amount: 8000, accountId: 'acc-mbb', toAccountId: 'acc-atome', method: 'Transfer', date: addDays(today, -12), note: 'Atome 1st payment' });

  s = must(saveRecurring(s, { name: 'Unifi', type: 'expense', amount: 12900, accountId: 'acc-mbb', categoryId: 'c-phone', freq: 'monthly', nextDate: addMonths(`${today.slice(0, 8)}15`, today.slice(8) >= '15' ? 1 : 0), autoPost: false }));
  s = must(saveRecurring(s, { name: 'Rent', type: 'expense', amount: 120000, accountId: 'acc-pbb', categoryId: 'c-home', freq: 'monthly', nextDate: addMonths(`${today.slice(0, 8)}03`, 1) }));
  s = must(saveRecurring(s, { name: 'Netflix', type: 'expense', amount: 5490, accountId: 'acc-uob', categoryId: 'c-subs', freq: 'monthly', nextDate: addDays(today, 4) }));
  s = must(saveRecurring(s, { name: 'Salary', type: 'income', amount: 520000, accountId: 'acc-mbb', categoryId: 'i-salary', freq: 'monthly', nextDate: addMonths(`${today.slice(0, 8)}25`, today.slice(8) >= '25' ? 1 : 0) }));

  s = must(saveBudget(s, { categoryId: '', limit: 300000 }));
  s = must(saveBudget(s, { categoryId: 'c-food', limit: 60000 }));
  s = must(saveBudget(s, { categoryId: 'c-shop', limit: 30000 }));
  s = must(saveBudget(s, { categoryId: 'c-petrol', limit: 25000 }));

  s = must(saveGoal(s, { name: 'Emergency fund', target: 1500000, targetDate: addMonths(today, 10), color: '#0e9f6e' }));
  s = must(addGoalEntry(s, s.goals[0].id, { amount: 420000, date: addMonths(today, -2), note: 'Start' }));
  s = must(addGoalEntry(s, s.goals[0].id, { amount: 50000, date: addMonths(today, -1) }));
  s = must(saveGoal(s, { name: 'Trip to Japan', target: 600000, targetDate: addMonths(today, 6), color: '#c2255c' }));
  s = must(addGoalEntry(s, s.goals[1].id, { amount: 90000, date: addDays(today, -20) }));

  s = must(saveDebt(s, { person: 'Aiman', direction: 'lent', amount: 15000, date: addDays(today, -25), dueDate: addDays(today, 5), note: 'Concert tickets' }));
  s = must(addDebtPayment(s, s.debts[0].id, { amount: 5000, date: addDays(today, -10) }));
  s = must(saveDebt(s, { person: 'Mum', direction: 'borrowed', amount: 50000, date: addMonths(today, -2), note: 'Car service' }));

  return must(updateSettings(s, { sample: true, onboarded: true }));
}
