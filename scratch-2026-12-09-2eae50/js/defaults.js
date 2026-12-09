// Starting accounts and categories, and the empty state shape.

export const SCHEMA_VERSION = 1;

export const ACCOUNT_TYPES = {
  cash: { label: 'Cash', liability: false },
  ewallet: { label: 'E-wallet', liability: false },
  bank: { label: 'Bank account', liability: false },
  credit: { label: 'Credit card', liability: true },
  paylater: { label: 'Pay later', liability: true },
};

export const METHODS = ['Card', 'Transfer', 'DuitNow QR', 'FPX', 'Auto-debit', 'Online'];

export const DEFAULT_METHOD = { cash: '', ewallet: 'DuitNow QR', bank: 'Card', credit: 'Card', paylater: 'Online' };

export const FREQUENCIES = {
  weekly: 'Every week',
  biweekly: 'Every 2 weeks',
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  yearly: 'Every year',
};

export const PALETTE = ['#1240e0', '#0e9f6e', '#e8590c', '#c2255c', '#7048e8', '#1098ad', '#d9a400', '#5c7cfa', '#2f9e44', '#e03131', '#868e96', '#ae3ec9'];

const account = (id, name, type, color, extra = {}) => ({
  id, name, type, color, opening: 0, archived: false, ...extra,
});

export function defaultAccounts() {
  return [
    account('acc-cash', 'Cash', 'cash', '#2f9e44'),
    account('acc-tng', "Touch 'n Go eWallet", 'ewallet', '#1c64f2'),
    account('acc-pbb', 'Public Bank', 'bank', '#d6336c'),
    account('acc-mbb', 'Maybank', 'bank', '#d9a400'),
    account('acc-uob', 'UOB Credit Card', 'credit', '#1b2a6b', { limit: 0, dueDay: 0 }),
    account('acc-spl', 'Shopee PayLater', 'paylater', '#ee4d2d', { limit: 0, dueDay: 0 }),
    account('acc-atome', 'Atome Card', 'paylater', '#7a8c00', { limit: 0, dueDay: 0 }),
  ];
}

const cat = (id, name, kind, color) => ({ id, name, kind, color, archived: false });

export function defaultCategories() {
  return [
    cat('c-food', 'Food & drinks', 'expense', '#e8590c'),
    cat('c-groc', 'Groceries', 'expense', '#2f9e44'),
    cat('c-trans', 'Transport', 'expense', '#1098ad'),
    cat('c-petrol', 'Petrol & tolls', 'expense', '#495057'),
    cat('c-shop', 'Shopping', 'expense', '#c2255c'),
    cat('c-bills', 'Bills & utilities', 'expense', '#1240e0'),
    cat('c-phone', 'Phone & internet', 'expense', '#5c7cfa'),
    cat('c-home', 'Rent & home', 'expense', '#7048e8'),
    cat('c-subs', 'Subscriptions', 'expense', '#ae3ec9'),
    cat('c-health', 'Health', 'expense', '#e03131'),
    cat('c-fun', 'Entertainment', 'expense', '#f08c00'),
    cat('c-care', 'Personal care', 'expense', '#d6336c'),
    cat('c-edu', 'Education', 'expense', '#0c8599'),
    cat('c-family', 'Family', 'expense', '#9c36b5'),
    cat('c-gift', 'Gifts & donations', 'expense', '#c92a2a'),
    cat('c-travel', 'Travel', 'expense', '#1971c2'),
    cat('c-fees', 'Fees & interest', 'expense', '#868e96'),
    cat('c-other', 'Other spending', 'expense', '#adb5bd'),
    cat('i-salary', 'Salary', 'income', '#0e9f6e'),
    cat('i-side', 'Side income', 'income', '#2b8a3e'),
    cat('i-bonus', 'Bonus', 'income', '#5c940d'),
    cat('i-refund', 'Refunds & cashback', 'income', '#1098ad'),
    cat('i-gift', 'Gifts received', 'income', '#ae3ec9'),
    cat('i-interest', 'Interest & dividends', 'income', '#1240e0'),
    cat('i-other', 'Other income', 'income', '#868e96'),
  ];
}

export const FEE_CATEGORY_ID = 'c-fees';

export function emptyState() {
  return {
    version: SCHEMA_VERSION,
    accounts: defaultAccounts(),
    categories: defaultCategories(),
    transactions: [],
    budgets: [],
    recurring: [],
    plans: [],
    goals: [],
    debts: [],
    settings: {
      periodStartDay: 1,
      pinHash: '',
      pinSalt: '',
      lastBackupAt: '',
      onboarded: false,
    },
  };
}
