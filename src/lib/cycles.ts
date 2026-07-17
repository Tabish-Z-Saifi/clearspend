// Statement-cycle math (F6/F7). Self-contained on purpose: no imports, so the
// logic can be sanity-run directly under Node and reused by the data layer.
//
// A cycle is named by the month its statement closes in ('2026-07' closes in
// July). Cycle window: (previous close, close]. Boundaries come from the
// card's expectedClosingDay unless a reconciled cycle recorded the actual
// close date, which then wins.

export interface CycleBoundary {
  actualCloseDate: Date | null
  confirmed: boolean
}

/** Keyed by cycle id 'YYYY-MM'. */
export type CycleMap = Record<string, CycleBoundary>

export function cycleKey(year: number, monthIndex: number): string {
  const d = new Date(year, monthIndex, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function parseCycleKey(key: string): { year: number; monthIndex: number } {
  const [y, m] = key.split('-').map(Number)
  return { year: y, monthIndex: m - 1 }
}

export const prevCycleKey = (key: string) => {
  const { year, monthIndex } = parseCycleKey(key)
  return cycleKey(year, monthIndex - 1)
}

export const nextCycleKey = (key: string) => {
  const { year, monthIndex } = parseCycleKey(key)
  return cycleKey(year, monthIndex + 1)
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

/** Expected close for the cycle ending in the given month, at end of day. */
export function expectedCloseDate(year: number, monthIndex: number, closingDay: number): Date {
  const norm = new Date(year, monthIndex, 1)
  const y = norm.getFullYear()
  const m = norm.getMonth()
  const day = Math.min(closingDay, daysInMonth(y, m))
  return new Date(y, m, day, 23, 59, 59, 999)
}

/** Close boundary honoring a reconciled actual close date when one exists. */
export function closeBoundary(
  year: number,
  monthIndex: number,
  closingDay: number,
  cycles?: CycleMap,
): Date {
  const key = cycleKey(year, monthIndex)
  const actual = cycles?.[key]?.actualCloseDate
  if (actual) {
    return new Date(actual.getFullYear(), actual.getMonth(), actual.getDate(), 23, 59, 59, 999)
  }
  return expectedCloseDate(year, monthIndex, closingDay)
}

/** Which cycle a transaction dated `date` belongs to. */
export function assignCycleKey(date: Date, closingDay: number, cycles?: CycleMap): string {
  const y = date.getFullYear()
  const m = date.getMonth()
  // A late actual close from last month can reach into this one, so check the
  // previous boundary first, then this month's, else it rolls to next cycle.
  if (date.getTime() <= closeBoundary(y, m - 1, closingDay, cycles).getTime()) {
    return cycleKey(y, m - 1)
  }
  if (date.getTime() <= closeBoundary(y, m, closingDay, cycles).getTime()) {
    return cycleKey(y, m)
  }
  return cycleKey(y, m + 1)
}

export function cycleWindow(
  key: string,
  closingDay: number,
  cycles?: CycleMap,
): { start: Date; end: Date } {
  const { year, monthIndex } = parseCycleKey(key)
  const end = closeBoundary(year, monthIndex, closingDay, cycles)
  const prevEnd = closeBoundary(year, monthIndex - 1, closingDay, cycles)
  return { start: new Date(prevEnd.getTime() + 1), end }
}

function absCalendarDays(a: Date, b: Date): number {
  const dayA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()
  const dayB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime()
  return Math.abs(Math.round((dayA - dayB) / 86_400_000))
}

/**
 * Closing dates drift ±1–2 days between cycles, so a transaction near an
 * unconfirmed boundary can't be bucketed with certainty yet (F6). It sits
 * near either its own cycle's close or the previous cycle's close.
 */
export function isNearUnconfirmedClose(
  txDate: Date,
  txCycleKey: string,
  closingDay: number,
  cycles?: CycleMap,
): boolean {
  const { year, monthIndex } = parseCycleKey(txCycleKey)
  if (!cycles?.[txCycleKey]?.confirmed) {
    if (absCalendarDays(txDate, closeBoundary(year, monthIndex, closingDay, cycles)) <= 2) {
      return true
    }
  }
  if (!cycles?.[prevCycleKey(txCycleKey)]?.confirmed) {
    if (absCalendarDays(txDate, closeBoundary(year, monthIndex - 1, closingDay, cycles)) <= 2) {
      return true
    }
  }
  return false
}
