import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  getDaysInMonth,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns'
import {
  assignCycleKey,
  closeBoundary,
  isNearUnconfirmedClose,
  nextCycleKey,
  parseCycleKey,
  type CycleMap,
} from './cycles'
import { monthKeyOf, weekStartsOnIndex } from './dates'
import { fmtMoney, round2 } from './money'
import { LEAK_THRESHOLD } from './types'
import type { CardDoc, Cycle, FixedExpense, IncomeSource, Transaction, UserSettings } from './types'

// ── transaction classification ──────────────────────────────────────────────
// A payment toward a card (paysCardId set) is a transfer: it moves money from
// the bank to the card and is never counted as spend or income — the original
// credit purchases were already counted when they happened.

export const isTransfer = (tx: Transaction) => tx.paysCardId != null
/** Income on a credit card is a refund to the card, not real income. */
export const isRealIncome = (tx: Transaction) =>
  tx.type === 'income' && tx.paymentMethod !== 'credit'
export const isCardRefund = (tx: Transaction) =>
  tx.type === 'income' && tx.paymentMethod === 'credit'
export const isSpend = (tx: Transaction) => tx.type === 'expense' && !isTransfer(tx)
export const isDiscretionary = (tx: Transaction, excluded: string[]) =>
  isSpend(tx) && !excluded.includes(tx.category)

// ── shapes ──────────────────────────────────────────────────────────────────

export interface MetricsInput {
  settings: UserSettings
  transactions: Transaction[]
  cards: CardDoc[]
  cyclesByCard: Record<string, Record<string, Cycle>>
  fixedExpenses: FixedExpense[]
  incomeSources: IncomeSource[]
  now: Date
}

export interface Warning {
  id: string
  severity: 'red' | 'amber'
  title: string
  body: string
}

export interface CardStats {
  monthSpend: number
  onStatement: number
  carryingNext: number
  unconfirmedCount: number
  currentCycleKey: string
  nextCloseDate: Date
}

export interface SavingsHorizon {
  id: string
  label: string
  date: Date
  daysUntil: number
}

export interface Metrics {
  monthLabel: string
  exposureByCard: Record<string, number>
  totalExposure: number
  netPosition: number
  projectedEOMNet: number
  month: {
    incomeMTD: number
    expensesMTD: number
    netMTD: number
    expectedMonthlyIncome: number
    monthIncomeBase: number
    fixedMonthly: number
    discretionaryBudget: number
    spentMTD: number
    safeToday: number
    daysElapsed: number
    daysRemaining: number
    weeklyLine: number
    weekSpent: number
    weekRemaining: number
    weekStart: Date
  }
  cardStats: Record<string, CardStats>
  leaks: {
    count: number
    total: number
    byCategory: { category: string; count: number; total: number }[]
  }
  streak: { current: number; best: number; weeksTracked: number; thisWeekUnder: boolean }
  savings: {
    paceMonth: number
    pace3m: number
    canUse3m: boolean
    horizons: SavingsHorizon[]
  }
  warnings: Warning[]
}

export function toCycleMap(cycles: Record<string, Cycle> | undefined): CycleMap {
  const map: CycleMap = {}
  for (const [key, c] of Object.entries(cycles ?? {})) {
    map[key] = { actualCloseDate: c.actualCloseDate, confirmed: c.confirmed }
  }
  return map
}

const normalizeMonthly = (s: IncomeSource) =>
  s.frequency === 'weekly'
    ? (s.expectedAmount * 52) / 12
    : s.frequency === 'biweekly'
      ? (s.expectedAmount * 26) / 12
      : s.expectedAmount

// ── the one derivation pass ─────────────────────────────────────────────────

export function computeMetrics(input: MetricsInput): Metrics {
  const { settings, transactions, cards, cyclesByCard, fixedExpenses, incomeSources, now } = input
  const excluded = settings.excludedFromDiscretionary
  const currency = settings.currency

  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
  const monthStart = startOfMonth(now)
  const daysInM = getDaysInMonth(now)
  const dayOfM = now.getDate()
  const daysElapsed = dayOfM
  const daysRemaining = daysInM - dayOfM + 1 // today still counts
  const weekIdx = weekStartsOnIndex(settings.weekStartsOn)
  const weekStart = startOfWeek(now, { weekStartsOn: weekIdx })

  const inMTD = (tx: Transaction) => tx.date >= monthStart && tx.date <= endOfToday
  const inWeek = (tx: Transaction) => tx.date >= weekStart && tx.date <= endOfToday

  // credit exposure (F4): starting balance + charges − refunds − payments
  const exposureByCard: Record<string, number> = {}
  for (const card of cards) exposureByCard[card.id] = card.startingBalance
  for (const tx of transactions) {
    if (tx.cardId && tx.paymentMethod === 'credit' && tx.cardId in exposureByCard) {
      exposureByCard[tx.cardId] += tx.type === 'expense' ? tx.amount : -tx.amount
    }
    if (tx.paysCardId && tx.paysCardId in exposureByCard) {
      exposureByCard[tx.paysCardId] -= tx.amount
    }
  }
  for (const id of Object.keys(exposureByCard)) exposureByCard[id] = round2(exposureByCard[id])
  const totalExposure = round2(Object.values(exposureByCard).reduce((s, n) => s + n, 0))
  const netPosition = round2(settings.actualBalance - totalExposure)

  // month-to-date flows
  let incomeMTD = 0
  let expensesMTD = 0
  let spentMTD = 0
  let weekSpent = 0
  for (const tx of transactions) {
    if (inMTD(tx)) {
      if (isRealIncome(tx)) incomeMTD += tx.amount
      if (isSpend(tx)) expensesMTD += tx.amount
      if (isDiscretionary(tx, excluded)) spentMTD += tx.amount
    }
    if (inWeek(tx) && isDiscretionary(tx, excluded)) weekSpent += tx.amount
  }
  incomeMTD = round2(incomeMTD)
  expensesMTD = round2(expensesMTD)
  spentMTD = round2(spentMTD)
  weekSpent = round2(weekSpent)
  const netMTD = round2(incomeMTD - expensesMTD)

  // safe-to-spend (F5): budget on whichever is larger — expected income for
  // the month or what actually landed — so a better-than-expected month
  // raises the line instead of hiding it.
  const expectedMonthlyIncome = round2(incomeSources.reduce((s, i) => s + normalizeMonthly(i), 0))
  const monthIncomeBase = Math.max(expectedMonthlyIncome, incomeMTD)
  const fixedMonthly = round2(fixedExpenses.reduce((s, f) => s + f.amount, 0))
  const discretionaryBudget = round2(monthIncomeBase - fixedMonthly)
  const safeToday = round2((discretionaryBudget - spentMTD) / daysRemaining)
  const weeklyLine = round2((discretionaryBudget / daysInM) * 7)
  const weekRemaining = round2(weeklyLine - weekSpent)

  // per-card statement view (F6)
  const cardStats: Record<string, CardStats> = {}
  for (const card of cards) {
    const cmap = toCycleMap(cyclesByCard[card.id])
    const currentKey = assignCycleKey(now, card.expectedClosingDay, cmap)
    const nextKey = nextCycleKey(currentKey)
    const { year, monthIndex } = parseCycleKey(currentKey)
    let monthSpend = 0
    let onStatement = 0
    let carryingNext = 0
    let unconfirmedCount = 0
    for (const tx of transactions) {
      if (tx.cardId !== card.id || tx.paymentMethod !== 'credit') continue
      const signed = tx.type === 'expense' ? tx.amount : -tx.amount
      if (inMTD(tx)) monthSpend += signed
      if (tx.cycleId === currentKey) onStatement += signed
      if (tx.cycleId === nextKey && inMTD(tx)) carryingNext += signed
      if (tx.cycleId && isNearUnconfirmedClose(tx.date, tx.cycleId, card.expectedClosingDay, cmap)) {
        unconfirmedCount += 1
      }
    }
    cardStats[card.id] = {
      monthSpend: round2(monthSpend),
      onStatement: round2(onStatement),
      carryingNext: round2(carryingNext),
      unconfirmedCount,
      currentCycleKey: currentKey,
      nextCloseDate: closeBoundary(year, monthIndex, card.expectedClosingDay, cmap),
    }
  }

  // leak report (F10): this week's spends under the threshold
  const leakMap = new Map<string, { count: number; total: number }>()
  let leakCount = 0
  let leakTotal = 0
  for (const tx of transactions) {
    if (!inWeek(tx) || !isSpend(tx) || tx.amount >= LEAK_THRESHOLD) continue
    const entry = leakMap.get(tx.category) ?? { count: 0, total: 0 }
    entry.count += 1
    entry.total += tx.amount
    leakMap.set(tx.category, entry)
    leakCount += 1
    leakTotal += tx.amount
  }
  const leaks = {
    count: leakCount,
    total: round2(leakTotal),
    byCategory: [...leakMap.entries()]
      .map(([category, v]) => ({ category, count: v.count, total: round2(v.total) }))
      .sort((a, b) => b.total - a.total),
  }

  // streaks (F13): completed weeks where discretionary spend stayed under the
  // weekly line. Past months use today's income sources and fixed expenses —
  // historical settings aren't versioned.
  const actualIncomeByMonth = new Map<string, number>()
  let firstTxDate: Date | null = null
  for (const tx of transactions) {
    if (isRealIncome(tx)) {
      const k = monthKeyOf(tx.date)
      actualIncomeByMonth.set(k, (actualIncomeByMonth.get(k) ?? 0) + tx.amount)
    }
    if (!firstTxDate || tx.date < firstTxDate) firstTxDate = tx.date
  }
  const spendByWeek = new Map<number, number>()
  for (const tx of transactions) {
    if (!isDiscretionary(tx, excluded)) continue
    const ws = startOfWeek(tx.date, { weekStartsOn: weekIdx }).getTime()
    spendByWeek.set(ws, (spendByWeek.get(ws) ?? 0) + tx.amount)
  }
  const weeklyLineFor = (weekStartDate: Date) => {
    const base = Math.max(
      expectedMonthlyIncome,
      actualIncomeByMonth.get(monthKeyOf(weekStartDate)) ?? 0,
    )
    return ((base - fixedMonthly) / getDaysInMonth(weekStartDate)) * 7
  }
  let current = 0
  let best = 0
  let run = 0
  let weeksTracked = 0
  if (firstTxDate) {
    let ws = startOfWeek(firstTxDate, { weekStartsOn: weekIdx })
    const results: boolean[] = []
    while (ws < weekStart) {
      results.push((spendByWeek.get(ws.getTime()) ?? 0) <= weeklyLineFor(ws))
      ws = addDays(ws, 7)
    }
    weeksTracked = results.length
    for (const under of results) {
      run = under ? run + 1 : 0
      if (run > best) best = run
    }
    for (let i = results.length - 1; i >= 0 && results[i]; i--) current += 1
  }
  const streak = { current, best, weeksTracked, thisWeekUnder: weekSpent <= weeklyLine }

  // savings projection (F9)
  const paceMonth = daysElapsed > 0 ? netMTD / daysElapsed : 0
  let net90 = 0
  const windowStart = subDays(now, 89)
  for (const tx of transactions) {
    if (tx.date < windowStart || tx.date > endOfToday) continue
    if (isRealIncome(tx)) net90 += tx.amount
    if (isSpend(tx)) net90 -= tx.amount
  }
  const daysOfHistory = firstTxDate
    ? Math.max(1, differenceInCalendarDays(endOfToday, firstTxDate) + 1)
    : 0
  const pace3m = daysOfHistory > 0 ? net90 / Math.min(90, daysOfHistory) : 0
  const canUse3m = firstTxDate != null && differenceInCalendarDays(now, firstTxDate) >= 60
  const horizonOf = (id: string, label: string, date: Date): SavingsHorizon => ({
    id,
    label,
    date,
    daysUntil: Math.max(0, differenceInCalendarDays(date, now)),
  })
  const savings = {
    paceMonth: round2(paceMonth),
    pace3m: round2(pace3m),
    canUse3m,
    horizons: [
      horizonOf('eom', 'Month-end', endOfMonth(now)),
      horizonOf('q', '3 months', addMonths(now, 3)),
      horizonOf('h', '6 months', addMonths(now, 6)),
      horizonOf('y', '1 year', addMonths(now, 12)),
    ],
  }

  // warnings (F12)
  const warnings: Warning[] = []
  const hasBudgetSignal = monthIncomeBase > 0
  const discPace = daysElapsed > 0 ? spentMTD / daysElapsed : 0
  const remainingFixed = fixedExpenses
    .filter((f) => f.dueDay > dayOfM)
    .reduce((s, f) => s + f.amount, 0)
  const remainingExpectedIncome = Math.max(expectedMonthlyIncome - incomeMTD, 0)
  const projectedEOMNet = round2(
    netPosition + remainingExpectedIncome - remainingFixed - discPace * (daysInM - dayOfM),
  )
  if (hasBudgetSignal && projectedEOMNet < 0) {
    warnings.push({
      id: 'eom-negative',
      severity: 'red',
      title: 'On track to end the month negative',
      body: `Projected end-of-month net position is ${fmtMoney(projectedEOMNet, currency)} at the current pace.`,
    })
  }
  if (hasBudgetSignal && weeklyLine > 0 && weekSpent > weeklyLine) {
    warnings.push({
      id: 'week-over',
      severity: 'amber',
      title: 'Over this week’s safe-to-spend',
      body: `${fmtMoney(weekSpent, currency)} spent against a ${fmtMoney(weeklyLine, currency)} weekly line.`,
    })
  }
  for (const card of cards) {
    const limit = card.creditLimit
    if (!limit || limit <= 0) continue
    const exposure = exposureByCard[card.id] ?? 0
    const ratio = exposure / limit
    if (ratio >= 0.8) {
      warnings.push({
        id: `limit-${card.id}`,
        severity: ratio >= 0.95 ? 'red' : 'amber',
        title: `${card.name} is near its limit`,
        body: `${fmtMoney(exposure, currency)} of ${fmtMoney(limit, currency)} (${Math.round(ratio * 100)}%).`,
      })
    }
  }

  return {
    monthLabel: format(now, 'MMMM yyyy'),
    exposureByCard,
    totalExposure,
    netPosition,
    projectedEOMNet,
    month: {
      incomeMTD,
      expensesMTD,
      netMTD,
      expectedMonthlyIncome,
      monthIncomeBase,
      fixedMonthly,
      discretionaryBudget,
      spentMTD,
      safeToday,
      daysElapsed,
      daysRemaining,
      weeklyLine,
      weekSpent,
      weekRemaining,
      weekStart,
    },
    cardStats,
    leaks,
    streak,
    savings,
    warnings,
  }
}
