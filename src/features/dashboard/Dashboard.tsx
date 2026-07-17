import { format, formatDistanceToNowStrict } from 'date-fns'
import {
  Bell,
  Calculator,
  ChevronRight,
  Droplets,
  Flame,
  Pencil,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { Button, Card, Chip, Field, SectionTitle, Sheet, inputClass } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import { addFcmToken, setActualBalance } from '../../data/ops'
import { LEAK_THRESHOLD } from '../../lib/types'
import { parseAmount } from '../../lib/money'
import { enableNotifications, notificationStatus } from '../../lib/push'
import type { Warning } from '../../lib/metrics'
import { PrePurchaseSheet } from './PrePurchaseSheet'

export function Dashboard({
  onOpenCards,
  onLogAmount,
}: {
  onOpenCards: () => void
  onLogAmount: (amount: number) => void
}) {
  const { metrics } = useData()
  const [prePurchaseOpen, setPrePurchaseOpen] = useState(false)
  const [balanceOpen, setBalanceOpen] = useState(false)

  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <header className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">ClearSpend</h1>
        <span className="text-sm text-ink2">{metrics.monthLabel}</span>
      </header>

      <div className="space-y-3">
        <WarningsBanner warnings={metrics.warnings} />
        <EnablePushCard />
        <SafeToSpendHero onCheckPurchase={() => setPrePurchaseOpen(true)} />
        <BalancesRow onEditBalance={() => setBalanceOpen(true)} />
        <CardsGlance onOpenCards={onOpenCards} />
        <LeakCard />
        <div className="grid grid-cols-2 gap-3">
          <StreakCard />
          <SavingsPaceCard />
        </div>
        <SavingsCard />
      </div>

      <PrePurchaseSheet
        open={prePurchaseOpen}
        onClose={() => setPrePurchaseOpen(false)}
        onLog={(amount) => {
          setPrePurchaseOpen(false)
          onLogAmount(amount)
        }}
      />
      <BalanceSheet open={balanceOpen} onClose={() => setBalanceOpen(false)} />
    </div>
  )
}

// ── warnings (F12 banner layer — shows on every open while active) ─────────

function WarningsBanner({ warnings }: { warnings: Warning[] }) {
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('cs-warn-dismissed') ?? '[]')
    } catch {
      return []
    }
  })
  const dismiss = (id: string) => {
    const next = [...dismissed, id]
    setDismissed(next)
    sessionStorage.setItem('cs-warn-dismissed', JSON.stringify(next))
  }
  const visible = warnings.filter((w) => !dismissed.includes(w.id))
  if (visible.length === 0) return null
  return (
    <div className="space-y-2">
      {visible.map((w) => (
        <div
          key={w.id}
          className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
            w.severity === 'red' ? 'border-neg/40 bg-neg/10' : 'border-warn/40 bg-warn/10'
          }`}
        >
          <TriangleAlert
            size={18}
            className={`mt-0.5 shrink-0 ${w.severity === 'red' ? 'text-neg' : 'text-warn'}`}
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{w.title}</p>
            <p className="text-xs text-ink2">{w.body}</p>
          </div>
          <button onClick={() => dismiss(w.id)} aria-label="Dismiss" className="text-ink2/60">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}

// ── push opt-in (needs a user gesture on iOS) ───────────────────────────────

function EnablePushCard() {
  const { uid } = useData()
  const [status, setStatus] = useState(notificationStatus)
  const [hidden, setHidden] = useState(() => localStorage.getItem('cs-push-dismissed') === '1')
  if (status !== 'default' || hidden) return null
  return (
    <Card className="flex items-center gap-3">
      <Bell size={18} className="shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-xs text-ink2">
        Get a notification when a budget warning trips.
      </p>
      <Button
        small
        onClick={() =>
          void enableNotifications((token) => addFcmToken(uid, token)).then(setStatus)
        }
      >
        Enable
      </Button>
      <button
        onClick={() => {
          localStorage.setItem('cs-push-dismissed', '1')
          setHidden(true)
        }}
        aria-label="Dismiss"
        className="text-ink2/60"
      >
        <X size={16} />
      </button>
    </Card>
  )
}

// ── safe-to-spend hero (F5 — the number the whole app orbits) ───────────────

function SafeToSpendHero({ onCheckPurchase }: { onCheckPurchase: () => void }) {
  const { metrics, money, moneyCompact } = useData()
  const m = metrics.month
  const ratio = m.weeklyLine > 0 ? m.weekSpent / m.weeklyLine : 0
  const barColor = ratio > 1 ? 'bg-neg' : ratio > 0.75 ? 'bg-warn' : 'bg-accent'
  return (
    <Card className="relative overflow-hidden">
      <div className="pointer-events-none absolute -top-24 right-0 h-48 w-48 rounded-full bg-accent/10 blur-3xl" />
      <p className="text-sm text-ink2">Safe to spend today</p>
      <p
        className={`mt-1 text-5xl font-bold tracking-tight tabular-nums ${
          m.safeToday < 0 ? 'text-neg' : 'text-accent'
        }`}
      >
        {moneyCompact(m.safeToday)}
      </p>
      <p className="mt-1 text-xs text-ink2">
        {m.daysRemaining} day{m.daysRemaining === 1 ? '' : 's'} left · monthly budget{' '}
        {money(m.discretionaryBudget)}
      </p>
      <div className="mt-4">
        <div className="mb-1 flex justify-between text-xs text-ink2">
          <span>This week</span>
          <span className="tabular-nums">
            {money(m.weekSpent)} of {money(m.weeklyLine)}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-raised">
          <div
            className={`h-full rounded-full ${barColor}`}
            style={{ width: `${Math.min(100, ratio * 100)}%` }}
          />
        </div>
      </div>
      <button
        onClick={onCheckPurchase}
        className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-raised px-3.5 py-2 text-sm text-ink"
      >
        <Calculator size={16} className="text-accent" />
        Can I afford something?
      </button>
    </Card>
  )
}

// ── the three balances (F4) ─────────────────────────────────────────────────

function BalancesRow({ onEditBalance }: { onEditBalance: () => void }) {
  const { metrics, settings, moneyCompact } = useData()
  const updated = settings.actualBalanceUpdatedAt
  return (
    <div className="grid grid-cols-3 gap-2">
      <button
        onClick={onEditBalance}
        className="rounded-2xl border border-line bg-surface p-3 text-left"
      >
        <p className="flex items-center gap-1 text-[11px] text-ink2">
          Actual <Pencil size={10} />
        </p>
        <p className="mt-1 truncate text-base font-semibold tabular-nums">
          {moneyCompact(settings.actualBalance)}
        </p>
        <p className="mt-0.5 truncate text-[10px] text-ink2/70">
          {updated ? formatDistanceToNowStrict(updated, { addSuffix: true }) : 'tap to set'}
        </p>
      </button>
      <div className="rounded-2xl border border-line bg-surface p-3">
        <p className="text-[11px] text-ink2">Credit owed</p>
        <p className="mt-1 truncate text-base font-semibold tabular-nums text-neg">
          {moneyCompact(metrics.totalExposure)}
        </p>
        <p className="mt-0.5 text-[10px] text-ink2/70">all cards</p>
      </div>
      <div className="rounded-2xl border border-line bg-surface p-3">
        <p className="text-[11px] text-ink2">Net position</p>
        <p
          className={`mt-1 truncate text-base font-semibold tabular-nums ${
            metrics.netPosition >= 0 ? 'text-pos' : 'text-neg'
          }`}
        >
          {moneyCompact(metrics.netPosition)}
        </p>
        <p className="mt-0.5 text-[10px] text-ink2/70">actual − credit</p>
      </div>
    </div>
  )
}

export function BalanceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { uid, settings, toast, money } = useData()
  const [value, setValue] = useState('')
  const save = () => {
    const n = parseAmount(value.replace(/^-/, ''))
    if (n == null) return
    const amount = value.trim().startsWith('-') ? -n : n
    setActualBalance(uid, amount)
    toast(`Bank balance set to ${money(amount)}`)
    setValue('')
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title="Update bank balance">
      <div className="space-y-4">
        <p className="text-xs text-ink2">
          No bank sync in v1 — this is the number you see in your banking app right now. Currently{' '}
          {money(settings.actualBalance)}.
        </p>
        <Field label="Current balance">
          <input
            inputMode="decimal"
            autoFocus
            placeholder="0.00"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Button onClick={save} className="w-full">
          Save
        </Button>
      </div>
    </Sheet>
  )
}

// ── per-card statement glance (F6) ──────────────────────────────────────────

function CardsGlance({ onOpenCards }: { onOpenCards: () => void }) {
  const { cards, metrics, moneyCompact } = useData()
  if (cards.length === 0) return null
  return (
    <Card onClick={onOpenCards}>
      <SectionTitle right={<ChevronRight size={14} />}>Cards</SectionTitle>
      <div className="space-y-3">
        {cards.map((card) => {
          const s = metrics.cardStats[card.id]
          if (!s) return null
          return (
            <div key={card.id}>
              <div className="flex items-baseline justify-between">
                <p className="text-sm font-medium">{card.name}</p>
                <p className="text-sm font-semibold tabular-nums text-neg">
                  {moneyCompact(metrics.exposureByCard[card.id] ?? 0)}
                </p>
              </div>
              <div className="mt-1 grid grid-cols-3 gap-2 text-[11px] text-ink2">
                <span>
                  Month <span className="text-ink tabular-nums">{moneyCompact(s.monthSpend)}</span>
                </span>
                <span>
                  Stmt <span className="text-ink tabular-nums">{moneyCompact(s.onStatement)}</span>
                </span>
                <span>
                  Next <span className="text-ink tabular-nums">{moneyCompact(s.carryingNext)}</span>
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-ink2/70">
                closes ~{format(s.nextCloseDate, 'MMM d')}
                {s.unconfirmedCount > 0 && (
                  <span className="text-warn"> · {s.unconfirmedCount} unconfirmed</span>
                )}
              </p>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ── leak report (F10) ───────────────────────────────────────────────────────

function LeakCard() {
  const { metrics, money } = useData()
  const { leaks } = metrics
  return (
    <Card>
      <SectionTitle right="this week">
        <span className="flex items-center gap-1.5">
          <Droplets size={14} className="text-warn" /> Small spends under {money(LEAK_THRESHOLD, { decimals: 0 })}
        </span>
      </SectionTitle>
      {leaks.count === 0 ? (
        <p className="text-xs text-ink2">None yet this week.</p>
      ) : (
        <>
          <p className="text-lg font-semibold tabular-nums">
            {money(leaks.total)} <span className="text-xs font-normal text-ink2">across {leaks.count}</span>
          </p>
          <div className="mt-2 space-y-1">
            {leaks.byCategory.slice(0, 4).map((c) => (
              <div key={c.category} className="flex justify-between text-xs text-ink2">
                <span>
                  {c.category} <span className="text-ink2/60">×{c.count}</span>
                </span>
                <span className="tabular-nums">{money(c.total)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}

// ── streaks (F13) ───────────────────────────────────────────────────────────

function StreakCard() {
  const { metrics } = useData()
  const { streak } = metrics
  return (
    <Card>
      <SectionTitle>Streak</SectionTitle>
      <p className="flex items-center gap-1.5 text-2xl font-bold tabular-nums">
        <Flame size={20} className={streak.current > 0 ? 'text-accent' : 'text-ink2/50'} />
        {streak.current}
        <span className="text-sm font-normal text-ink2">wk</span>
      </p>
      <p className="mt-1 text-[11px] text-ink2">
        best {streak.best} · {streak.thisWeekUnder ? 'this week on track' : 'this week over'}
      </p>
    </Card>
  )
}

function SavingsPaceCard() {
  const { metrics, moneyCompact } = useData()
  const pace = metrics.month.netMTD
  return (
    <Card>
      <SectionTitle>This month</SectionTitle>
      <p
        className={`text-2xl font-bold tabular-nums ${pace >= 0 ? 'text-pos' : 'text-neg'}`}
      >
        {moneyCompact(pace, { sign: true })}
      </p>
      <p className="mt-1 text-[11px] text-ink2">income − spending so far</p>
    </Card>
  )
}

// ── savings projection (F9) ─────────────────────────────────────────────────

function SavingsCard() {
  const { metrics, money } = useData()
  const { savings } = metrics
  const [mode, setMode] = useState<'month' | '3m'>('month')
  const pace = mode === '3m' && savings.canUse3m ? savings.pace3m : savings.paceMonth
  return (
    <Card>
      <SectionTitle>Savings projection</SectionTitle>
      <div className="mb-3 flex gap-2">
        <Chip selected={mode === 'month'} onClick={() => setMode('month')}>
          This month’s pace
        </Chip>
        <Chip selected={mode === '3m'} onClick={() => savings.canUse3m && setMode('3m')}>
          3-month avg
        </Chip>
      </div>
      {!savings.canUse3m && mode === '3m' && (
        <p className="mb-2 text-xs text-ink2">Unlocks after 2+ months of history.</p>
      )}
      <div className="space-y-1.5">
        {savings.horizons.map((h) => {
          const projected = pace * h.daysUntil
          return (
            <div key={h.id} className="flex items-center justify-between text-sm">
              <span className="text-ink2">
                {h.label} <span className="text-xs text-ink2/60">{format(h.date, 'MMM d')}</span>
              </span>
              <span
                className={`font-medium tabular-nums ${projected >= 0 ? 'text-pos' : 'text-neg'}`}
              >
                {money(projected, { sign: true, decimals: 0 })}
              </span>
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-[10px] text-ink2/70">
        at {money(pace, { sign: true })}/day · {mode === '3m' ? 'trailing 3-month' : 'this month’s'}{' '}
        pace
      </p>
    </Card>
  )
}
