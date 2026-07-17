// Debt payoff projection (F8). Self-contained for Node sanity runs.

export interface PayoffCardInput {
  id: string
  name: string
  balance: number
  apr: number // annual %, 0 when unknown
}

export type PayoffStrategy = 'avalanche' | 'snowball'

export interface PayoffResult {
  feasible: boolean
  months: number
  totalInterest: number
  debtFreeDate: Date | null
}

const MAX_MONTHS = 600

export function simulatePayoff(
  cards: PayoffCardInput[],
  monthlyPayment: number,
  strategy: PayoffStrategy,
  from: Date = new Date(),
): PayoffResult {
  const balances = cards.filter((c) => c.balance > 0.005).map((c) => ({ ...c }))
  if (balances.length === 0) {
    return { feasible: true, months: 0, totalInterest: 0, debtFreeDate: from }
  }
  if (monthlyPayment <= 0) {
    return { feasible: false, months: 0, totalInterest: 0, debtFreeDate: null }
  }

  let months = 0
  let totalInterest = 0

  while (balances.some((b) => b.balance > 0.005)) {
    months += 1
    if (months > MAX_MONTHS) return { feasible: false, months, totalInterest, debtFreeDate: null }

    const before = balances.reduce((s, b) => s + b.balance, 0)

    for (const b of balances) {
      if (b.balance <= 0.005) continue
      const interest = (b.balance * b.apr) / 100 / 12
      b.balance += interest
      totalInterest += interest
    }

    // Whole payment pool cascades down the strategy order each month.
    const order = [...balances].sort((a, b) =>
      strategy === 'avalanche' ? b.apr - a.apr || b.balance - a.balance : a.balance - b.balance,
    )
    let pool = monthlyPayment
    for (const b of order) {
      if (pool <= 0) break
      const pay = Math.min(pool, b.balance)
      b.balance -= pay
      pool -= pay
    }

    const after = balances.reduce((s, b) => s + b.balance, 0)
    if (after >= before - 0.005) {
      // payment doesn't outpace interest — the debt never shrinks
      return { feasible: false, months, totalInterest, debtFreeDate: null }
    }
  }

  const debtFreeDate = new Date(from.getFullYear(), from.getMonth() + months, from.getDate())
  return { feasible: true, months, totalInterest: Math.round(totalInterest * 100) / 100, debtFreeDate }
}
