// Starting accounts and categories, and the empty state shape.

export const SCHEMA_VERSION = 1;

export const ACCOUNT_TYPES = {
  cash: { label: 'Cash', liability: false },
  ewallet: { label: 'E-wallet', liability: false },
  bank: { label: 'Bank account', liability: false },
  credit: { label: 'Credit card', liability: true },
  paylater: { label: 'Pay later', liability: true },
};

/** What a card or pay later account shows as its main figure. */
export const DISPLAY_MODES = {
  owed: 'What I owe',
  available: 'Limit left to spend',
  used: 'Used this month',
};

export const METHODS =['Card', 'Transfer', 'DuitNow QR', 'FPX', 'Auto-debit', 'Online'];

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
    account('acc-uob', 'UOB Credit Card', 'credit', '#1b2a6b', { limit: 0, dueDay: 0, display: 'used' }),
    account('acc-spl', 'Shopee PayLater', 'paylater', '#ee4d2d', { limit: 0, dueDay: 0, display: 'owed', openingDue: '' }),
    account('acc-atome', 'Atome Card', 'paylater', '#7a8c00', { limit: 0, dueDay: 0, display: 'owed', openingDue: '' }),
  ];
}

const cat = (id, name, kind, color, extra = {}) => ({ id, name, kind, color, archived: false, ...extra });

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
    cat('c-insure', 'Insurance', 'expense', '#0b7285'),
    cat('c-loan', 'Loans (car, house, PTPTN)', 'expense', '#5f3dc4'),
    cat('c-savings', 'Savings put aside', 'expense', '#0ca678', { savings: true }),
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
export const SAVINGS_CATEGORY_ID = 'c-savings';

/** Categories added after the first release; older data gets them once (see backup.js). */
export const NEW_CATEGORY_IDS = ['c-insure', 'c-loan', 'c-savings'];

/**
 * Malaysian personal income tax reliefs worth keeping receipts for.
 * Limits are the usual yearly caps; LHDN changes them in the Budget, so they are a guide, not advice.
 */
export const TAX_RELIEFS = {
  lifestyle: { label: 'Lifestyle (books, phone, PC, internet)', cap: 250000 },
  sports: { label: 'Sports equipment and gym', cap: 100000 },
  medical: { label: 'Medical, check-up, dental (self, spouse, child)', cap: 1000000 },
  parents: { label: 'Medical for parents', cap: 800000 },
  education: { label: 'Education fees (self)', cap: 700000 },
  lifeins: { label: 'Life insurance / takaful', cap: 300000 },
  medins: { label: 'Education and medical insurance', cap: 400000 },
  sspn: { label: 'SSPN savings', cap: 800000 },
  prs: { label: 'PRS / deferred annuity', cap: 300000 },
  childcare: { label: 'Childcare / kindergarten', cap: 300000 },
  ev: { label: 'EV charging, composting', cap: 250000 },
  donation: { label: 'Approved donations (zakat is separate)', cap: 0 },
};

/** Ready-made repeating items: tap one to fill the form. */
export const RECURRING_PRESETS = [
  { name: 'Mobile plan', categoryId: 'c-phone', freq: 'monthly', method: 'Auto-debit' },
  { name: 'Home internet', categoryId: 'c-phone', freq: 'monthly', method: 'Auto-debit' },
  { name: 'Life / medical insurance', categoryId: 'c-insure', freq: 'monthly', method: 'Auto-debit', tax: 'lifeins' },
  { name: 'Car insurance', categoryId: 'c-insure', freq: 'yearly', method: 'Online' },
  { name: 'Road tax', categoryId: 'c-trans', freq: 'yearly', method: 'Online' },
  { name: 'TNB electricity', categoryId: 'c-bills', freq: 'monthly', method: 'FPX' },
  { name: 'Water', categoryId: 'c-bills', freq: 'monthly', method: 'FPX' },
  { name: 'Rent', categoryId: 'c-home', freq: 'monthly', method: 'Transfer' },
  { name: 'Car loan', categoryId: 'c-loan', freq: 'monthly', method: 'Auto-debit' },
  { name: 'PTPTN', categoryId: 'c-loan', freq: 'monthly', method: 'Auto-debit' },
  { name: 'Streaming', categoryId: 'c-subs', freq: 'monthly', method: 'Card' },
  { name: 'Gym', categoryId: 'c-health', freq: 'monthly', method: 'Card', tax: 'sports' },
  { name: 'Savings transfer', categoryId: 'c-savings', freq: 'monthly', method: 'Transfer' },
  { name: 'Salary', categoryId: 'i-salary', freq: 'monthly', type: 'income' },
];

/** Things worth a reminder that are not payments. */
export const REMINDER_PRESETS = [
  { name: 'Passport expires', repeat: 'none', lead: 180 },
  { name: 'Road tax renewal', repeat: 'yearly', lead: 14 },
  { name: 'Car insurance renewal', repeat: 'yearly', lead: 30 },
  { name: 'Driving licence renewal', repeat: 'none', lead: 30 },
  { name: 'Warranty ends', repeat: 'none', lead: 30 },
  { name: 'Car service', repeat: 'none', lead: 7 },
  { name: 'Submit tax (e-Filing)', repeat: 'yearly', lead: 14 },
  { name: 'Anniversary / birthday', repeat: 'yearly', lead: 7 },
];

export const REMINDER_REPEATS = { none: 'Once', monthly: 'Every month', yearly: 'Every year' };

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
    reminders: [],
    settings: {
      periodStartDay: 1,
      pinHash: '',
      pinSalt: '',
      lastBackupAt: '',
      onboarded: false,
      catsAdded: NEW_CATEGORY_IDS,
    },
  };
}
