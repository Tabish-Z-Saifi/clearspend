import { useState } from 'react'
import { Button, Sheet } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import { parseAmount, round2 } from '../../lib/money'

/**
 * Pre-purchase check (F11): shows what safe-to-spend would look like if a
 * hypothetical amount were spent, before committing to logging it.
 */
export function PrePurchaseSheet({
  open,
  onClose,
  onLog,
}: {
  open: boolean
  onClose: () => void
  onLog: (amount: number) => void
}) {
  const { metrics, money } = useData()
  const [amountStr, setAmountStr] = useState('')
  const amount = parseAmount(amountStr)

  const m = metrics.month
  const todayAfter =
    amount != null ? round2((m.discretionaryBudget - m.spentMTD - amount) / m.daysRemaining) : null
  const weekAfter = amount != null ? round2(m.weekRemaining - amount) : null

  const verdict =
    amount == null || todayAfter == null || weekAfter == null
      ? null
      : weekAfter < 0
        ? { tone: 'text-neg', text: `Would put this week over by ${money(-weekAfter)}.` }
        : todayAfter < 0
          ? { tone: 'text-warn', text: 'Over today’s line, but still inside the weekly one.' }
          : { tone: 'text-pos', text: 'Fits your budget.' }

  const Row = ({ label, before, after }: { label: string; before: number; after: number | null }) => (
    <div className="flex items-center justify-between rounded-xl bg-raised px-3.5 py-3">
      <span className="text-sm text-ink2">{label}</span>
      <span className="text-sm tabular-nums">
        <span className="text-ink2">{money(before)}</span>
        {after != null && (
          <>
            <span className="mx-2 text-ink2/50">→</span>
            <span className={`font-semibold ${after < 0 ? 'text-neg' : 'text-ink'}`}>
              {money(after)}
            </span>
          </>
        )}
      </span>
    </div>
  )

  return (
    <Sheet open={open} onClose={onClose} title="Can I afford it?">
      <div className="space-y-4">
        <input
          inputMode="decimal"
          autoFocus
          placeholder="0.00"
          value={amountStr}
          onChange={(e) => setAmountStr(e.target.value)}
          className="w-full rounded-xl border border-line bg-raised px-3.5 py-3 text-center text-3xl font-bold tabular-nums text-ink placeholder:text-ink2/40 outline-none focus:border-accent"
        />
        <Row label="Safe to spend today" before={m.safeToday} after={todayAfter} />
        <Row label="Left this week" before={m.weekRemaining} after={weekAfter} />
        {verdict && <p className={`text-center text-sm font-medium ${verdict.tone}`}>{verdict.text}</p>}
        <Button
          disabled={amount == null}
          onClick={() => amount != null && onLog(amount)}
          className="w-full"
        >
          Log it as an expense
        </Button>
      </div>
    </Sheet>
  )
}
