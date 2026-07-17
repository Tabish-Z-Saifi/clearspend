import { useState } from 'react'
import { Button, Chip, Field, inputClass, Segmented, Sheet } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import {
  addTransaction,
  deleteTransaction,
  updateTransaction,
  type TxInput,
} from '../../data/ops'
import { atNoon, fromDateInputValue, toDateInputValue } from '../../lib/dates'
import { parseAmount } from '../../lib/money'
import type { NeedOrWant, PayMethod, Transaction, TxType } from '../../lib/types'

// The quick-add form (F1) doubles as the edit form (F2): pass `existing`.
// Mount with a fresh `key` per open so the initializers below run each time.

const LAST_METHOD_KEY = 'cs-qa-method'
const LAST_CARD_KEY = 'cs-qa-card'
const NEED_WANT_MAP_KEY = 'cs-qa-needwant'

function rememberedNeedWant(category: string): NeedOrWant {
  try {
    const map = JSON.parse(localStorage.getItem(NEED_WANT_MAP_KEY) ?? '{}')
    return map[category] === 'need' ? 'need' : 'want'
  } catch {
    return 'want'
  }
}

function rememberChoices(input: TxInput) {
  localStorage.setItem(LAST_METHOD_KEY, input.paymentMethod)
  if (input.cardId) localStorage.setItem(LAST_CARD_KEY, input.cardId)
  if (input.type === 'expense' && input.needOrWant) {
    try {
      const map = JSON.parse(localStorage.getItem(NEED_WANT_MAP_KEY) ?? '{}')
      map[input.category] = input.needOrWant
      localStorage.setItem(NEED_WANT_MAP_KEY, JSON.stringify(map))
    } catch {
      // localStorage full/blocked — defaults just won't stick
    }
  }
}

export function QuickAddSheet({
  open,
  onClose,
  existing = null,
  prefillAmount = null,
}: {
  open: boolean
  onClose: () => void
  existing?: Transaction | null
  prefillAmount?: number | null
}) {
  const { uid, settings, cards, cyclesByCard, toast, money } = useData()

  const [type, setType] = useState<TxType>(existing?.type ?? 'expense')
  const [amountStr, setAmountStr] = useState(
    existing ? String(existing.amount) : prefillAmount ? String(prefillAmount) : '',
  )
  const [category, setCategory] = useState(existing?.category ?? '')
  const [method, setMethod] = useState<PayMethod>(() => {
    if (existing) return existing.paymentMethod
    const last = localStorage.getItem(LAST_METHOD_KEY)
    return last === 'cash' || last === 'credit' ? last : 'debit'
  })
  const [cardId, setCardId] = useState<string | null>(() => {
    if (existing) return existing.cardId
    const last = localStorage.getItem(LAST_CARD_KEY)
    return last && cards.some((c) => c.id === last) ? last : (cards[0]?.id ?? null)
  })
  const [needOrWant, setNeedOrWant] = useState<NeedOrWant>(existing?.needOrWant ?? null)
  const [paysCardId, setPaysCardId] = useState<string | null>(existing?.paysCardId ?? null)
  const [dateStr, setDateStr] = useState(toDateInputValue(existing?.date ?? new Date()))
  const [note, setNote] = useState(existing?.note ?? '')
  const [error, setError] = useState('')

  const isExpense = type === 'expense'
  // credit applies to expenses (charges) and to income (refunds to the card)
  const showCardPicker = method === 'credit'
  const showPaysCard =
    isExpense && method !== 'credit' && cards.length > 0 && (category === 'Debt Payment' || paysCardId != null)

  const pickCategory = (c: string) => {
    setCategory(c)
    if (isExpense && !existing) setNeedOrWant(rememberedNeedWant(c))
  }

  const switchType = (t: TxType) => {
    setType(t)
    if (t === 'income') {
      setCategory('Income')
      setNeedOrWant(null)
      setPaysCardId(null)
    } else if (!existing) {
      setCategory('')
    }
  }

  const save = () => {
    const amount = parseAmount(amountStr)
    if (!amount) return setError('Enter an amount above zero.')
    if (!category) return setError('Pick a category.')
    if (method === 'credit' && !cardId) return setError('Pick a card (or add one in the Cards tab).')
    const date = fromDateInputValue(dateStr) ?? atNoon(new Date())

    const input: TxInput = {
      date,
      amount,
      type,
      category,
      needOrWant: isExpense ? (needOrWant ?? rememberedNeedWant(category)) : null,
      paymentMethod: method,
      cardId: method === 'credit' ? cardId : null,
      paysCardId: isExpense && method !== 'credit' ? paysCardId : null,
      note,
    }
    if (existing) updateTransaction(uid, existing.id, input, cards, cyclesByCard)
    else addTransaction(uid, input, cards, cyclesByCard)
    rememberChoices(input)
    toast(`${existing ? 'Updated' : 'Saved'} — ${money(amount)} ${category}`)
    onClose()
  }

  const remove = () => {
    if (!existing) return
    if (!window.confirm('Delete this transaction?')) return
    deleteTransaction(uid, existing.id)
    toast('Transaction deleted')
    onClose()
  }

  const categories = settings.categories.filter((c) => (isExpense ? c !== 'Income' : true))

  return (
    <Sheet open={open} onClose={onClose} title={existing ? 'Edit transaction' : 'Add transaction'}>
      <div className="space-y-4">
        <Segmented<TxType>
          options={[
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
          ]}
          value={type}
          onChange={switchType}
        />

        <input
          inputMode="decimal"
          autoFocus={!existing}
          placeholder="0.00"
          value={amountStr}
          onChange={(e) => setAmountStr(e.target.value)}
          className="w-full rounded-xl border border-line bg-raised px-3.5 py-3 text-center text-3xl font-bold tabular-nums text-ink placeholder:text-ink2/40 outline-none focus:border-accent"
        />

        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink2">Category</span>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <Chip key={c} selected={category === c} onClick={() => pickCategory(c)}>
                {c}
              </Chip>
            ))}
          </div>
        </div>

        <Segmented<PayMethod>
          options={[
            { value: 'cash', label: 'Cash' },
            { value: 'debit', label: 'Debit' },
            { value: 'credit', label: 'Credit' },
          ]}
          value={method}
          onChange={setMethod}
        />

        {showCardPicker &&
          (cards.length > 0 ? (
            <div>
              <span className="mb-1.5 block text-xs font-medium text-ink2">
                {type === 'income' ? 'Refund to card' : 'Card'}
              </span>
              <div className="flex flex-wrap gap-2">
                {cards.map((c) => (
                  <Chip key={c.id} selected={cardId === c.id} onClick={() => setCardId(c.id)}>
                    {c.name}
                  </Chip>
                ))}
              </div>
              {type === 'income' && (
                <p className="mt-1 text-xs text-ink2/70">
                  Counts as a card refund — reduces that card’s balance, not income.
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-warn">No cards yet — add one in the Cards tab first.</p>
          ))}

        {isExpense && (
          <Segmented<'need' | 'want'>
            options={[
              { value: 'need', label: 'Need' },
              { value: 'want', label: 'Want' },
            ]}
            value={needOrWant === 'need' ? 'need' : 'want'}
            onChange={setNeedOrWant}
          />
        )}

        {showPaysCard && (
          <Field label="Pays down card" hint="Marks this as a transfer — it won’t count as spending.">
            <select
              value={paysCardId ?? ''}
              onChange={(e) => setPaysCardId(e.target.value || null)}
              className={inputClass}
            >
              <option value="">None</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Note (optional)">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="—"
              className={inputClass}
            />
          </Field>
        </div>

        {error && <p className="text-sm text-neg">{error}</p>}

        <Button onClick={save} className="w-full">
          {existing ? 'Update' : 'Save'}
        </Button>
        {existing && (
          <Button onClick={remove} variant="danger" className="w-full" small>
            Delete
          </Button>
        )}
      </div>
    </Sheet>
  )
}
