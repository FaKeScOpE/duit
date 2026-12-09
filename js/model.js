// Read-only calculations over the app state. Pure functions only.
import { ACCOUNT_TYPES, FEE_CATEGORY_ID } from './defaults.js';
import { addDays, addMonths, daysBetween, parseDate, periodDays, shiftPeriod, toDateStr } from './money.js';

export const isLiability = (account) => ACCOUNT_TYPES[account?.type]?.liability === true;

/** What leaves the source account: the amount plus any fee charged with it. */
export const txTotal = (t) => t.amount + (t.fee || 0);

export const byId = (list, id) => list.find((x) => x.id === id);

const inRange = (t, start, end) => t.date >= start && t.date <= end;

/** Map of accountId -> signed balance in sen. Liabilities are negative when owed. */
export function balances(state, upTo = null) {
  const map = new Map(state.accounts.map((a) => [a.id, a.opening || 0]));
  const add = (id, v) => { if (map.has(id)) map.set(id, map.get(id) + v); };
  for (const t of state.transactions) {
    if (upTo && t.date > upTo) continue;
    if (t.type === 'income') add(t.accountId, t.amount - (t.fee || 0));
    else if (t.type === 'expense') add(t.accountId, -txTotal(t));
    else if (t.type === 'transfer') {
      add(t.accountId, -txTotal(t));
      add(t.toAccountId, t.amount);
    }
  }
  return map;
}

/** Display figures for one account. */
export function accountInfo(account, balance) {
  if (!isLiability(account)) return { balance, owed: 0, available: balance, usedPct: 0 };
  const owed = Math.max(0, -balance);
  const limit = account.limit || 0;
  return {
    balance,
    owed,
    available: limit ? limit - owed : null,
    usedPct: limit ? Math.min(100, Math.round((owed / limit) * 100)) : 0,
  };
}

export function netWorth(state, upTo = null) {
  const bal = balances(state, upTo);
  let assets = 0;
  let liabilities = 0;
  for (const a of state.accounts) {
    const b = bal.get(a.id) || 0;
    if (isLiability(a)) {
      liabilities += Math.max(0, -b);
      assets += Math.max(0, b); // an overpaid card is money you have
    } else assets += b;
  }
  return { assets, liabilities, net: assets - liabilities };
}

function sumInto(map, key, value) {
  map.set(key, (map.get(key) || 0) + value);
}

const sortedEntries = (map) => [...map.entries()].map(([id, amount]) => ({ id, amount })).sort((a, b) => b.amount - a.amount);

/** Income, spending and breakdowns for a period. Transfers are not spending; fees are. */
export function periodSummary(state, period) {
  const byCategory = new Map();
  const incomeByCategory = new Map();
  const byAccount = new Map();
  const byMethod = new Map();
  let income = 0;
  let expense = 0;
  let count = 0;
  let largest = null;
  for (const t of state.transactions) {
    if (!inRange(t, period.start, period.end)) continue;
    count += 1;
    const fee = t.fee || 0;
    if (fee) {
      expense += fee;
      sumInto(byCategory, FEE_CATEGORY_ID, fee);
      sumInto(byAccount, t.accountId, fee);
    }
    if (t.type === 'income') {
      income += t.amount;
      sumInto(incomeByCategory, t.categoryId, t.amount);
    } else if (t.type === 'expense') {
      expense += t.amount;
      sumInto(byCategory, t.categoryId, t.amount);
      sumInto(byAccount, t.accountId, t.amount);
      sumInto(byMethod, t.method || 'Not set', t.amount);
      if (!largest || t.amount > largest.amount) largest = t;
    }
  }
  const net = income - expense;
  return {
    income,
    expense,
    net,
    savingsRate: income > 0 ? Math.round((net / income) * 100) : null,
    byCategory: sortedEntries(byCategory),
    incomeByCategory: sortedEntries(incomeByCategory),
    byAccount: sortedEntries(byAccount),
    byMethod: sortedEntries(byMethod),
    count,
    largest,
  };
}

/** Running total of spending for each day of the period. */
export function cumulativeSpend(state, period) {
  const days = periodDays(period);
  const daily = new Array(days).fill(0);
  for (const t of state.transactions) {
    if (!inRange(t, period.start, period.end)) continue;
    const spend = (t.type === 'expense' ? t.amount : 0) + (t.fee || 0);
    if (spend) daily[daysBetween(period.start, t.date)] += spend;
  }
  let run = 0;
  return daily.map((v) => (run += v));
}

/** The last n periods ending with `period`, oldest first. */
export function trend(state, period, n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const p = shiftPeriod(period, -i);
    const s = periodSummary(state, p);
    out.push({ period: p, income: s.income, expense: s.expense, net: s.net, netWorth: netWorth(state, p.end).net });
  }
  return out;
}

/** Budget progress with a pace check: are we spending faster than the days passing? */
export function budgetStatus(state, period, today) {
  const summary = periodSummary(state, period);
  const spentBy = new Map(summary.byCategory.map((c) => [c.id, c.amount]));
  const days = periodDays(period);
  const elapsed = Math.min(days, Math.max(0, daysBetween(period.start, today) + 1));
  return state.budgets.map((b) => {
    const spent = b.categoryId ? spentBy.get(b.categoryId) || 0 : summary.expense;
    const pct = b.limit ? Math.round((spent / b.limit) * 100) : 0;
    const expected = Math.round((b.limit * elapsed) / days);
    const status = spent > b.limit ? 'over' : pct >= 80 ? 'warn' : 'ok';
    return { budget: b, spent, left: b.limit - spent, pct, status, aheadOfPace: spent > expected && status !== 'over' };
  });
}

// ---------- pay later schedules ----------

/** Next bill date after a purchase: the due day of the following month, or one month later. */
export function nextBillDate(account, purchaseDate) {
  if (!account.dueDay) return addMonths(purchaseDate, 1);
  const d = parseDate(purchaseDate);
  const firstOfNextMonth = toDateStr(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  return addMonths(firstOfNextMonth, 0, account.dueDay);
}

/** The next date on or after `from` that falls on the account's due day. */
export function nextDueDay(account, from) {
  const d = parseDate(from);
  const thisMonth = addMonths(toDateStr(new Date(d.getFullYear(), d.getMonth(), 1)), 0, account.dueDay);
  return thisMonth >= from ? thisMonth : addMonths(thisMonth, 1, account.dueDay);
}

/** Split a total into n instalments; the last one absorbs the rounding. */
export function splitInstalments(total, count) {
  const per = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? total - per * (count - 1) : per));
}

/**
 * Every instalment owed on a pay later account, oldest due first.
 * Repayments (money moved into the account, refunds) clear the earliest rows first.
 */
export function paylaterSchedule(state, account, today) {
  const rows = [];
  if ((account.opening || 0) < 0) {
    rows.push({ due: account.dueDay ? nextDueDay(account, today) : today, amount: -account.opening, label: 'Starting balance', txId: null, n: 1, of: 1 });
  }
  let repaid = 0;
  for (const t of state.transactions) {
    if (t.type === 'expense' && t.accountId === account.id) {
      const count = t.instalments?.count || 1;
      const first = t.instalments?.firstDue || nextBillDate(account, t.date);
      // Due-day accounts keep their day (the 31st stays the 31st after February).
      const anchor = t.instalments?.anchorDay || (!t.instalments?.firstDue && account.dueDay) || parseDate(first).getDate();
      splitInstalments(txTotal(t), count).forEach((amount, i) => {
        rows.push({ due: addMonths(first, i, anchor), amount, label: t.note || '', txId: t.id, n: i + 1, of: count });
      });
    } else if (t.type === 'transfer' && t.accountId === account.id) {
      repaid -= txTotal(t); // cash taken out of a pay later account adds to what is owed
    } else if ((t.type === 'transfer' && t.toAccountId === account.id) || (t.type === 'income' && t.accountId === account.id)) {
      repaid += t.amount;
    }
  }
  rows.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  let pool = repaid;
  return rows.map((r) => {
    const cover = Math.max(0, Math.min(r.amount, pool));
    pool -= cover;
    const remaining = r.amount - cover;
    return { ...r, paid: cover, remaining, done: remaining === 0, late: remaining > 0 && r.due < today };
  });
}

/** Instalments still running for one purchase. */
export function purchaseProgress(schedule, txId) {
  const rows = schedule.filter((r) => r.txId === txId);
  const remaining = rows.reduce((s, r) => s + r.remaining, 0);
  const paidCount = rows.filter((r) => r.done).length;
  const next = rows.find((r) => !r.done) || null;
  return { rows, remaining, paidCount, count: rows.length, next };
}

// ---------- what's coming up ----------

/** Bills, instalments, card payments and debts due within `horizon` days (late ones included). */
export function upcoming(state, today, horizon = 14) {
  const until = addDays(today, horizon);
  const items = [];
  const bal = balances(state);
  for (const a of state.accounts) {
    if (a.archived && !(bal.get(a.id) < 0)) continue;
    if (a.type === 'paylater') {
      const groups = new Map();
      for (const r of paylaterSchedule(state, a, today)) {
        if (r.done || r.due > until) continue;
        const g = groups.get(r.due) || { kind: 'paylater', accountId: a.id, date: r.due, amount: 0, count: 0 };
        g.amount += r.remaining;
        g.count += 1;
        groups.set(r.due, g);
      }
      items.push(...groups.values());
    } else if (a.type === 'credit' && a.dueDay) {
      const owed = Math.max(0, -(bal.get(a.id) || 0));
      const date = nextDueDay(a, today);
      if (owed > 0 && date <= until) items.push({ kind: 'card', accountId: a.id, date, amount: owed, count: 1 });
    }
  }
  for (const r of state.recurring) {
    if (r.active && r.nextDate <= until) items.push({ kind: 'recurring', id: r.id, date: r.nextDate, amount: r.amount, count: 1 });
  }
  for (const d of state.debts) {
    const s = debtStatus(d);
    if (!s.settled && d.dueDate && d.dueDate <= until) items.push({ kind: 'debt', id: d.id, date: d.dueDate, amount: s.remaining, count: 1 });
  }
  return items.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

// ---------- goals and debts ----------

export function goalStatus(goal, today) {
  const saved = goal.entries.reduce((s, e) => s + e.amount, 0);
  const left = Math.max(0, goal.target - saved);
  const pct = goal.target ? Math.min(100, Math.round((saved / goal.target) * 100)) : 0;
  let perMonth = null;
  if (goal.targetDate && left > 0 && goal.targetDate > today) {
    const months = Math.max(1, Math.ceil(daysBetween(today, goal.targetDate) / 30.44));
    perMonth = Math.ceil(left / months);
  }
  return { saved, left, pct, perMonth, reached: saved >= goal.target && goal.target > 0 };
}

export function debtStatus(debt) {
  const paid = debt.payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, debt.amount - paid);
  return { paid, remaining, settled: remaining === 0, pct: debt.amount ? Math.min(100, Math.round((paid / debt.amount) * 100)) : 0 };
}

export function debtTotals(state) {
  let owedToMe = 0;
  let iOwe = 0;
  for (const d of state.debts) {
    const r = debtStatus(d).remaining;
    if (d.direction === 'lent') owedToMe += r;
    else iOwe += r;
  }
  return { owedToMe, iOwe };
}

// ---------- activity list ----------

export function filterTransactions(state, { q = '', type = '', accountId = '', categoryId = '', start = '', end = '' } = {}) {
  const needle = q.trim().toLowerCase();
  const catName = new Map(state.categories.map((c) => [c.id, c.name.toLowerCase()]));
  return state.transactions
    .filter((t) => {
      if (type && t.type !== type) return false;
      if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false;
      if (categoryId && t.categoryId !== categoryId) return false;
      if (start && t.date < start) return false;
      if (end && t.date > end) return false;
      if (!needle) return true;
      const amountText = (t.amount / 100).toFixed(2);
      return (t.note || '').toLowerCase().includes(needle) || (catName.get(t.categoryId) || '').includes(needle) || amountText.includes(needle);
    })
    .sort(newestFirst);
}

export function newestFirst(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return (b.createdAt || '').localeCompare(a.createdAt || '');
}
