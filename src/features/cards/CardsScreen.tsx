import { format } from 'date-fns'
import { Check, ChevronDown, ChevronUp, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, Card, EmptyState, Field, SectionTitle, Sheet, inputClass } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import { deleteCard, reconcileCycle, saveCard } from '../../data/ops'
import {
  assignCycleKey,
  expectedCloseDate,
  parseCycleKey,
  prevCycleKey,
  type CycleMap,
} from '../../lib/cycles'
import { fromDateInputValue, toDateInputValue } from '../../lib/dates'
import { parseAmount, round2 } from '../../lib/money'
import { simulatePayoff, type PayoffStrategy } from '../../lib/payoff'
import { toCycleMap } from '../../lib/metrics'
import type { CardDoc, Transaction } from '../../lib/types'

const monthLabelOf = (key: string) => {
  const { year, monthIndex } = parseCycleKey(key)
  return format(new Date(year, monthIndex, 1), 'MMM yyyy')
}

/** Net new charges (charges − refunds) the app tracked for one cycle bucket. */
function trackedForCycle(transactions: Transaction[], cardId: string, key: string): number {
  let sum = 0
  for (const tx of transactions) {
    if (tx.cardId !== cardId || tx.cycleId !== key) continue
    sum += tx.type === 'expense' ? tx.amount : -tx.amount
  }
  return round2(sum)
}

export function CardsScreen() {
  const { cards } = useData()
  const [formCard, setFormCard] = useState<CardDoc | 'new' | null>(null)

  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Cards</h1>
        <button
          onClick={() => setFormCard('new')}
          className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink2"
        >
          <Plus size={16} /> Add card
        </button>
      </header>

      {cards.length === 0 && (
        <EmptyState
          title="No cards yet"
          body="Add a credit card to track statement cycles and exposure."
        />
      )}

      <div className="space-y-3">
        {cards.map((card) => (
          <CardItem key={card.id} card={card} onEdit={() => setFormCard(card)} />
        ))}
      </div>

      <PayoffSection />

      {formCard && (
        <CardFormSheet
          key={formCard === 'new' ? 'new' : formCard.id}
          card={formCard === 'new' ? null : formCard}
          onClose={() => setFormCard(null)}
        />
      )}
    </div>
  )
}

function CardItem({ card, onEdit }: { card: CardDoc; onEdit: () => void }) {
  const { metrics, cyclesByCard, transactions, money, moneyCompact } = useData()
  const [expanded, setExpanded] = useState(false)
  const [reconciling, setReconciling] = useState(false)

  const exposure = metrics.exposureByCard[card.id] ?? 0
  const stats = metrics.cardStats[card.id]
  const limitRatio = card.creditLimit && card.creditLimit > 0 ? exposure / card.creditLimit : null

  const cycles = cyclesByCard[card.id] ?? {}
  const cycleHistory = Object.values(cycles).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 6)

  return (
    <Card>
      <button onClick={() => setExpanded((e) => !e)} className="w-full text-left">
        <div className="flex items-baseline justify-between">
          <p className="font-semibold">{card.name}</p>
          <p className="text-lg font-bold tabular-nums text-neg">{moneyCompact(exposure)}</p>
        </div>
        {limitRatio != null && (
          <div className="mt-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-raised">
              <div
                className={`h-full rounded-full ${
                  limitRatio >= 0.95 ? 'bg-neg' : limitRatio >= 0.8 ? 'bg-warn' : 'bg-accent'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, limitRatio * 100))}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] text-ink2/70">
              {Math.round(limitRatio * 100)}% of {money(card.creditLimit ?? 0, { decimals: 0 })} limit
            </p>
          </div>
        )}
        {stats && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-raised py-2">
              <p className="text-[10px] text-ink2">Month</p>
              <p className="text-sm font-semibold tabular-nums">{moneyCompact(stats.monthSpend)}</p>
            </div>
            <div className="rounded-xl bg-raised py-2">
              <p className="text-[10px] text-ink2">This stmt</p>
              <p className="text-sm font-semibold tabular-nums">{moneyCompact(stats.onStatement)}</p>
            </div>
            <div className="rounded-xl bg-raised py-2">
              <p className="text-[10px] text-ink2">Carrying</p>
              <p className="text-sm font-semibold tabular-nums">{moneyCompact(stats.carryingNext)}</p>
            </div>
          </div>
        )}
        <p className="mt-2 flex items-center justify-between text-[11px] text-ink2">
          <span>
            closes ~{stats ? format(stats.nextCloseDate, 'MMM d') : `day ${card.expectedClosingDay}`}
            {stats && stats.unconfirmedCount > 0 && (
              <span className="text-warn"> · {stats.unconfirmedCount} unconfirmed</span>
            )}
          </span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </p>
      </button>

      {expanded && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="flex gap-2">
            <Button small className="flex-1" onClick={() => setReconciling(true)}>
              Reconcile statement
            </Button>
            <Button small variant="ghost" className="flex-1" onClick={onEdit}>
              Edit card
            </Button>
          </div>
          {cycleHistory.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs font-medium text-ink2">Statement history</p>
              {cycleHistory.map((c) => {
                const tracked = trackedForCycle(transactions, card.id, c.id)
                const diff = c.statementTotal != null ? round2(c.statementTotal - tracked) : null
                return (
                  <div key={c.id} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-ink2">
                      {monthLabelOf(c.id)}
                      {c.confirmed && <Check size={12} className="text-pos" />}
                      {c.actualCloseDate && (
                        <span className="text-ink2/60">
                          closed {format(c.actualCloseDate, 'MMM d')}
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums text-ink2">
                      {c.statementTotal != null ? money(c.statementTotal) : money(tracked)}
                      {diff != null && Math.abs(diff) >= 0.01 && (
                        <span className="text-warn"> ({money(diff, { sign: true })} vs app)</span>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {reconciling && <ReconcileSheet card={card} onClose={() => setReconciling(false)} />}
    </Card>
  )
}

// ── card form ───────────────────────────────────────────────────────────────

function CardFormSheet({ card, onClose }: { card: CardDoc | null; onClose: () => void }) {
  const { uid, cyclesByCard, toast } = useData()
  const [name, setName] = useState(card?.name ?? '')
  const [closingDay, setClosingDay] = useState(String(card?.expectedClosingDay ?? 28))
  const [apr, setApr] = useState(card?.apr != null ? String(card.apr) : '')
  const [limit, setLimit] = useState(card?.creditLimit != null ? String(card.creditLimit) : '')
  const [starting, setStarting] = useState(card ? String(card.startingBalance) : '')
  const [error, setError] = useState('')

  const save = () => {
    const day = Math.round(Number(closingDay))
    if (!name.trim()) return setError('Give the card a name.')
    if (!Number.isFinite(day) || day < 1 || day > 31) return setError('Closing day must be 1–31.')
    const aprNum = apr.trim() === '' ? null : Number(apr)
    if (aprNum != null && (!Number.isFinite(aprNum) || aprNum < 0)) return setError('APR looks off.')
    const limitNum = limit.trim() === '' ? null : Number(limit)
    if (limitNum != null && (!Number.isFinite(limitNum) || limitNum <= 0))
      return setError('Credit limit looks off.')
    const startNum = starting.trim() === '' ? 0 : Number(starting)
    if (!Number.isFinite(startNum)) return setError('Starting balance looks off.')

    saveCard(
      uid,
      {
        name: name.trim(),
        expectedClosingDay: day,
        apr: aprNum,
        creditLimit: limitNum,
        startingBalance: round2(startNum),
      },
      card?.id,
    )
    toast(card ? 'Card updated' : 'Card added')
    onClose()
  }

  const remove = () => {
    if (!card) return
    if (!window.confirm(`Delete ${card.name}? Its transactions stay in the ledger.`)) return
    deleteCard(uid, card.id, Object.keys(cyclesByCard[card.id] ?? {}))
    toast('Card deleted')
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={card ? 'Edit card' : 'Add card'}>
      <div className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Visa Infinite" className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Closing day" hint="Best guess; reconciliation corrects it.">
            <input inputMode="numeric" value={closingDay} onChange={(e) => setClosingDay(e.target.value)} className={inputClass} />
          </Field>
          <Field label="APR % (optional)">
            <input inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value)} placeholder="20.99" className={inputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Credit limit (optional)">
            <input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="5000" className={inputClass} />
          </Field>
          <Field label="Starting balance" hint="Owed before tracking began.">
            <input inputMode="decimal" value={starting} onChange={(e) => setStarting(e.target.value)} placeholder="0" className={inputClass} />
          </Field>
        </div>
        {error && <p className="text-sm text-neg">{error}</p>}
        <Button onClick={save} className="w-full">
          {card ? 'Update' : 'Add card'}
        </Button>
        {card && (
          <Button onClick={remove} variant="danger" className="w-full" small>
            Delete card
          </Button>
        )}
      </div>
    </Sheet>
  )
}

// ── statement reconciliation (F7) ───────────────────────────────────────────

function ReconcileSheet({ card, onClose }: { card: CardDoc; onClose: () => void }) {
  const { uid, transactions, cyclesByCard, toast, money } = useData()
  const cycles = cyclesByCard[card.id]
  const cmap = useMemo(() => toCycleMap(cycles), [cycles])

  // candidates: the current cycle and the three before it; default to the most
  // recent one that has already closed but isn't confirmed — i.e. the
  // statement that just arrived
  const candidates = useMemo(() => {
    const now = new Date()
    const current = assignCycleKey(now, card.expectedClosingDay, cmap)
    const keys = [current]
    for (let i = 0; i < 3; i++) keys.push(prevCycleKey(keys[keys.length - 1]))
    return keys
  }, [card.expectedClosingDay, cmap])

  const defaultKey = useMemo(() => {
    const now = Date.now()
    for (const key of candidates) {
      const { year, monthIndex } = parseCycleKey(key)
      const closed = expectedCloseDate(year, monthIndex, card.expectedClosingDay).getTime() <= now
      if (closed && !cmap[key]?.confirmed) return key
    }
    return candidates[1]
  }, [candidates, card.expectedClosingDay, cmap])

  const [cycleKeySel, setCycleKeySel] = useState(defaultKey)
  const [dateStr, setDateStr] = useState(() => {
    const { year, monthIndex } = parseCycleKey(defaultKey)
    return toDateInputValue(expectedCloseDate(year, monthIndex, card.expectedClosingDay))
  })
  const [totalStr, setTotalStr] = useState('')
  const [error, setError] = useState('')

  const pickCycle = (key: string) => {
    setCycleKeySel(key)
    const existing = cmap[key]?.actualCloseDate
    const { year, monthIndex } = parseCycleKey(key)
    setDateStr(
      toDateInputValue(existing ?? expectedCloseDate(year, monthIndex, card.expectedClosingDay)),
    )
  }

  // live preview: what the app would have on this statement with the chosen
  // actual close date applied
  const actualDate = fromDateInputValue(dateStr)
  const previewTracked = useMemo(() => {
    if (!actualDate) return null
    const overridden: CycleMap = {
      ...cmap,
      [cycleKeySel]: { actualCloseDate: actualDate, confirmed: true },
    }
    let sum = 0
    for (const tx of transactions) {
      if (tx.cardId !== card.id || tx.paymentMethod !== 'credit') continue
      if (assignCycleKey(tx.date, card.expectedClosingDay, overridden) !== cycleKeySel) continue
      sum += tx.type === 'expense' ? tx.amount : -tx.amount
    }
    return round2(sum)
  }, [actualDate, cmap, cycleKeySel, transactions, card])

  const total = parseAmount(totalStr)
  const diff = total != null && previewTracked != null ? round2(total - previewTracked) : null

  const confirm = () => {
    if (!actualDate) return setError('Pick the actual close date.')
    if (total == null) return setError('Enter the statement’s new-charges total.')
    const result = reconcileCycle(uid, card, cycleKeySel, actualDate, total, transactions, cycles)
    const bits = [`${monthLabelOf(cycleKeySel)} confirmed`]
    if (result.reassigned > 0) bits.push(`${result.reassigned} transaction${result.reassigned === 1 ? '' : 's'} re-bucketed`)
    if (result.newClosingDay != null) bits.push(`closing day now ${result.newClosingDay}`)
    toast(bits.join(' · '))
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={`Reconcile ${card.name}`}>
      <div className="space-y-4">
        <Field label="Statement cycle">
          <select value={cycleKeySel} onChange={(e) => pickCycle(e.target.value)} className={inputClass}>
            {candidates.map((key) => (
              <option key={key} value={key}>
                {monthLabelOf(key)}
                {cmap[key]?.confirmed ? ' ✓ confirmed' : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Actual close date">
            <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} className={inputClass} />
          </Field>
          <Field label="New charges total" hint="Purchases on the statement, not the full balance.">
            <input inputMode="decimal" value={totalStr} onChange={(e) => setTotalStr(e.target.value)} placeholder="0.00" className={inputClass} />
          </Field>
        </div>
        {previewTracked != null && (
          <div className="rounded-xl bg-raised px-3.5 py-3 text-sm">
            <div className="flex justify-between">
              <span className="text-ink2">App tracked for this window</span>
              <span className="font-semibold tabular-nums">{money(previewTracked)}</span>
            </div>
            {diff != null && (
              <div className="mt-1 flex justify-between text-xs">
                <span className="text-ink2">Difference vs statement</span>
                <span className={`tabular-nums ${Math.abs(diff) < 0.01 ? 'text-pos' : 'text-warn'}`}>
                  {Math.abs(diff) < 0.01 ? 'matches' : money(diff, { sign: true })}
                </span>
              </div>
            )}
          </div>
        )}
        {error && <p className="text-sm text-neg">{error}</p>}
        <Button onClick={confirm} className="w-full">
          Confirm cycle
        </Button>
      </div>
    </Sheet>
  )
}

// ── debt payoff forecast (F8) ───────────────────────────────────────────────

function PayoffSection() {
  const { cards, metrics, money } = useData()
  const [paymentStr, setPaymentStr] = useState(
    () => localStorage.getItem('cs-payoff-payment') ?? '500',
  )
  const payment = parseAmount(paymentStr) ?? 0

  const inputs = cards
    .map((c) => ({
      id: c.id,
      name: c.name,
      balance: metrics.exposureByCard[c.id] ?? 0,
      apr: c.apr ?? 0,
    }))
    .filter((c) => c.balance > 0)

  if (inputs.length === 0) return null
  const missingApr = cards.some((c) => c.apr == null && (metrics.exposureByCard[c.id] ?? 0) > 0)

  const setPayment = (v: string) => {
    setPaymentStr(v)
    localStorage.setItem('cs-payoff-payment', v)
  }

  const Strategy = ({ strategy, label }: { strategy: PayoffStrategy; label: string }) => {
    const r = simulatePayoff(inputs, payment, strategy)
    return (
      <div className="rounded-xl bg-raised p-3">
        <p className="text-xs font-medium text-ink2">{label}</p>
        {r.feasible && r.debtFreeDate ? (
          <>
            <p className="mt-1 text-base font-bold">{format(r.debtFreeDate, 'MMM yyyy')}</p>
            <p className="text-[11px] text-ink2">
              {r.months} mo · {money(r.totalInterest, { decimals: 0 })} interest
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-warn">Payment too low — it never pays off.</p>
        )}
      </div>
    )
  }

  return (
    <div className="mt-6">
      <SectionTitle>Debt payoff forecast</SectionTitle>
      <Card>
        <Field label="Monthly payment">
          <input inputMode="decimal" value={paymentStr} onChange={(e) => setPayment(e.target.value)} className={inputClass} />
        </Field>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Strategy strategy="avalanche" label="Avalanche (highest APR first)" />
          <Strategy strategy="snowball" label="Snowball (smallest first)" />
        </div>
        {missingApr && (
          <p className="mt-2 text-[10px] text-ink2/70">Cards without an APR are assumed 0%.</p>
        )}
      </Card>
    </div>
  )
}
