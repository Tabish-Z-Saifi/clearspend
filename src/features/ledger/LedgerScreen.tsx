import { endOfMonth, format, startOfMonth, subDays, subMonths } from 'date-fns'
import { ArrowRightLeft, SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CategoryIcon } from '../../components/categoryIcon'
import { Button, Chip, EmptyState, Field, Sheet, inputClass } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import { isNearUnconfirmedClose } from '../../lib/cycles'
import { fromDateInputValue } from '../../lib/dates'
import { isRealIncome, isSpend, toCycleMap } from '../../lib/metrics'
import type { PayMethod, Transaction } from '../../lib/types'
import { QuickAddSheet } from '../quickadd/QuickAddSheet'

type Preset = 'month' | 'last-month' | '30d' | 'all' | 'custom'

interface Filters {
  preset: Preset
  from: string
  to: string
  categories: string[]
  methods: PayMethod[]
  cardIds: string[]
}

const PRESET_LABELS: Record<Preset, string> = {
  month: 'This month',
  'last-month': 'Last month',
  '30d': 'Last 30 days',
  all: 'All time',
  custom: 'Custom',
}

function presetRange(f: Filters, now: Date): { from: Date | null; to: Date | null } {
  switch (f.preset) {
    case 'month':
      return { from: startOfMonth(now), to: null }
    case 'last-month': {
      const lm = subMonths(now, 1)
      return { from: startOfMonth(lm), to: endOfMonth(lm) }
    }
    case '30d':
      return { from: subDays(now, 29), to: null }
    case 'all':
      return { from: null, to: null }
    case 'custom':
      return { from: fromDateInputValue(f.from), to: fromDateInputValue(f.to) }
  }
}

export function LedgerScreen() {
  const { transactions, cards, cyclesByCard, money } = useData()
  const [filters, setFilters] = useState<Filters>({
    preset: 'month',
    from: '',
    to: '',
    categories: [],
    methods: [],
    cardIds: [],
  })
  const [filterOpen, setFilterOpen] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)

  const cardsById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])

  const filtered = useMemo(() => {
    const { from, to } = presetRange(filters, new Date())
    const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59) : null
    return transactions.filter((tx) => {
      if (from && tx.date < from) return false
      if (toEnd && tx.date > toEnd) return false
      if (filters.categories.length > 0 && !filters.categories.includes(tx.category)) return false
      if (filters.methods.length > 0 && !filters.methods.includes(tx.paymentMethod)) return false
      if (
        filters.cardIds.length > 0 &&
        !filters.cardIds.includes(tx.cardId ?? '') &&
        !filters.cardIds.includes(tx.paysCardId ?? '')
      )
        return false
      return true
    })
  }, [transactions, filters])

  const totals = useMemo(() => {
    let income = 0
    let spend = 0
    for (const tx of filtered) {
      if (isRealIncome(tx)) income += tx.amount
      if (isSpend(tx)) spend += tx.amount
    }
    return { income, spend, net: income - spend }
  }, [filtered])

  const byDay = useMemo(() => {
    const groups: { day: string; date: Date; txs: Transaction[] }[] = []
    for (const tx of filtered) {
      const day = format(tx.date, 'yyyy-MM-dd')
      const last = groups[groups.length - 1]
      if (last && last.day === day) last.txs.push(tx)
      else groups.push({ day, date: tx.date, txs: [tx] })
    }
    return groups
  }, [filtered])

  const activeFilterCount =
    (filters.preset !== 'month' ? 1 : 0) +
    (filters.categories.length > 0 ? 1 : 0) +
    (filters.methods.length > 0 ? 1 : 0) +
    (filters.cardIds.length > 0 ? 1 : 0)

  const isUnconfirmed = (tx: Transaction) => {
    if (!tx.cardId || !tx.cycleId) return false
    const card = cardsById.get(tx.cardId)
    if (!card) return false
    return isNearUnconfirmedClose(
      tx.date,
      tx.cycleId,
      card.expectedClosingDay,
      toCycleMap(cyclesByCard[card.id]),
    )
  }

  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Ledger</h1>
        <button
          onClick={() => setFilterOpen(true)}
          className="relative flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink2"
        >
          <SlidersHorizontal size={16} />
          {PRESET_LABELS[filters.preset]}
          {activeFilterCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[10px] font-bold text-[#04120D]">
              {activeFilterCount}
            </span>
          )}
        </button>
      </header>

      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl border border-line bg-surface py-2">
          <p className="text-ink2">In</p>
          <p className="font-semibold tabular-nums text-pos">{money(totals.income, { decimals: 0 })}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface py-2">
          <p className="text-ink2">Out</p>
          <p className="font-semibold tabular-nums">{money(totals.spend, { decimals: 0 })}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface py-2">
          <p className="text-ink2">Net</p>
          <p className={`font-semibold tabular-nums ${totals.net >= 0 ? 'text-pos' : 'text-neg'}`}>
            {money(totals.net, { decimals: 0, sign: true })}
          </p>
        </div>
      </div>

      {byDay.length === 0 && (
        <EmptyState title="Nothing here" body="No transactions match these filters." />
      )}

      <div className="space-y-4">
        {byDay.map((group) => (
          <div key={group.day}>
            <p className="mb-1.5 px-1 text-xs font-medium text-ink2">
              {format(group.date, 'EEE, MMM d')}
            </p>
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              {group.txs.map((tx, i) => (
                <TxRow
                  key={tx.id}
                  tx={tx}
                  divider={i > 0}
                  unconfirmed={isUnconfirmed(tx)}
                  cardName={(id) => cardsById.get(id)?.name ?? 'Unknown card'}
                  onClick={() => setEditing(tx)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filters={filters}
        onChange={setFilters}
      />

      {editing && (
        <QuickAddSheet
          key={editing.id}
          open
          existing={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function TxRow({
  tx,
  divider,
  unconfirmed,
  cardName,
  onClick,
}: {
  tx: Transaction
  divider: boolean
  unconfirmed: boolean
  cardName: (id: string) => string
  onClick: () => void
}) {
  const { money } = useData()
  const isTransferTx = tx.paysCardId != null
  const isIncomeTx = tx.type === 'income'
  const refund = isIncomeTx && tx.paymentMethod === 'credit'

  const subtitleBits = [
    tx.note || null,
    tx.paymentMethod === 'credit' && tx.cardId ? cardName(tx.cardId) : tx.paymentMethod,
    isTransferTx && tx.paysCardId ? `→ ${cardName(tx.paysCardId)}` : null,
    refund ? 'refund' : null,
  ].filter(Boolean)

  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-raised ${
        divider ? 'border-t border-line' : ''
      }`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-raised text-ink2">
        {isTransferTx ? <ArrowRightLeft size={18} /> : <CategoryIcon category={tx.category} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          {tx.category}
          {unconfirmed && (
            <span
              title="Close to the statement boundary — cycle unconfirmed"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn"
            />
          )}
        </span>
        <span className="block truncate text-xs text-ink2">{subtitleBits.join(' · ')}</span>
      </span>
      <span
        className={`shrink-0 text-sm font-semibold tabular-nums ${
          isIncomeTx ? 'text-pos' : 'text-ink'
        }`}
      >
        {isIncomeTx ? '+' : ''}
        {money(tx.amount)}
      </span>
    </button>
  )
}

function FilterSheet({
  open,
  onClose,
  filters,
  onChange,
}: {
  open: boolean
  onClose: () => void
  filters: Filters
  onChange: (f: Filters) => void
}) {
  const { settings, cards, transactions } = useData()
  const categories = useMemo(() => {
    const set = new Set(settings.categories)
    for (const tx of transactions) set.add(tx.category)
    return [...set]
  }, [settings.categories, transactions])

  const toggle = <T,>(list: T[], v: T): T[] =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v]

  return (
    <Sheet open={open} onClose={onClose} title="Filters">
      <div className="space-y-4">
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink2">Date range</span>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
              <Chip
                key={p}
                selected={filters.preset === p}
                onClick={() => onChange({ ...filters, preset: p })}
              >
                {PRESET_LABELS[p]}
              </Chip>
            ))}
          </div>
        </div>

        {filters.preset === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              <input
                type="date"
                value={filters.from}
                onChange={(e) => onChange({ ...filters, from: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="To">
              <input
                type="date"
                value={filters.to}
                onChange={(e) => onChange({ ...filters, to: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
        )}

        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink2">Categories</span>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <Chip
                key={c}
                selected={filters.categories.includes(c)}
                onClick={() => onChange({ ...filters, categories: toggle(filters.categories, c) })}
              >
                {c}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink2">Payment method</span>
          <div className="flex gap-2">
            {(['cash', 'debit', 'credit'] as PayMethod[]).map((m) => (
              <Chip
                key={m}
                selected={filters.methods.includes(m)}
                onClick={() => onChange({ ...filters, methods: toggle(filters.methods, m) })}
              >
                {m}
              </Chip>
            ))}
          </div>
        </div>

        {cards.length > 0 && (
          <div>
            <span className="mb-1.5 block text-xs font-medium text-ink2">Card</span>
            <div className="flex flex-wrap gap-2">
              {cards.map((c) => (
                <Chip
                  key={c.id}
                  selected={filters.cardIds.includes(c.id)}
                  onClick={() => onChange({ ...filters, cardIds: toggle(filters.cardIds, c.id) })}
                >
                  {c.name}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-3">
          <Button
            variant="ghost"
            className="flex-1"
            onClick={() =>
              onChange({ preset: 'month', from: '', to: '', categories: [], methods: [], cardIds: [] })
            }
          >
            Reset
          </Button>
          <Button className="flex-1" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
