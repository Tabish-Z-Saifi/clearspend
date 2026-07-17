export type TxType = 'income' | 'expense'
export type PayMethod = 'cash' | 'debit' | 'credit'
export type NeedOrWant = 'need' | 'want' | null

export interface Transaction {
  id: string
  date: Date
  amount: number
  type: TxType
  category: string
  needOrWant: NeedOrWant // always null for income
  paymentMethod: PayMethod
  cardId: string | null // set when paymentMethod === 'credit'
  cycleId: string | null // 'YYYY-MM' statement cycle, credit transactions only
  paysCardId: string | null // set when this expense pays down a card → treated as a transfer, not spend
  note: string
  createdAt: Date
}

export interface CardDoc {
  id: string
  name: string
  expectedClosingDay: number // 1–31; day of month the statement usually closes
  apr: number | null // annual %, used by payoff projections
  creditLimit: number | null
  startingBalance: number // balance carried from before tracking began
  createdAt: Date
}

export interface Cycle {
  id: string // 'YYYY-MM' — the month this cycle closes in
  expectedCloseDate: Date
  actualCloseDate: Date | null
  confirmed: boolean
  statementTotal: number | null // real new-charges total entered at reconciliation
}

export interface FixedExpense {
  id: string
  name: string
  amount: number
  dueDay: number // 1–31
  category: string
}

export type IncomeFrequency = 'weekly' | 'biweekly' | 'monthly'

export interface IncomeSource {
  id: string
  name: string
  expectedAmount: number
  frequency: IncomeFrequency
}

export interface UserSettings {
  currency: string
  categories: string[]
  weekStartsOn: 'Sunday' | 'Monday'
  // Spending in these categories is assumed covered by fixed expenses, so it
  // doesn't draw down safe-to-spend.
  excludedFromDiscretionary: string[]
  actualBalance: number // bank balance, entered manually (no bank sync in v1)
  actualBalanceUpdatedAt: Date | null
}

export const DEFAULT_CATEGORIES = [
  'Groceries',
  'Dining & Takeout',
  'Transportation',
  'Bills & Utilities',
  'Subscriptions',
  'Shopping',
  'Entertainment',
  'Health',
  'Debt Payment',
  'Income',
  'Other',
]

export const DEFAULT_EXCLUDED = ['Bills & Utilities', 'Subscriptions', 'Debt Payment']

export const DEFAULT_SETTINGS: UserSettings = {
  currency: 'CAD',
  categories: DEFAULT_CATEGORIES,
  weekStartsOn: 'Sunday',
  excludedFromDiscretionary: DEFAULT_EXCLUDED,
  actualBalance: 0,
  actualBalanceUpdatedAt: null,
}

/** Leak report threshold (F10): transactions under this amount count as small spends. */
export const LEAK_THRESHOLD = 15
