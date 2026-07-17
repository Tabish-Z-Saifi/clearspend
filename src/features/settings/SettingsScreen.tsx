import { signOut } from 'firebase/auth'
import { format, startOfMonth } from 'date-fns'
import { Bell, Copy, Download, LogOut, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, Chip, Field, Segmented, SectionTitle, Sheet, inputClass } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import {
  addFcmToken,
  deleteFixedExpense,
  deleteIncomeSource,
  saveFixedExpense,
  saveIncomeSource,
  saveSettings,
} from '../../data/ops'
import { transactionsToCsv, shareOrDownload } from '../../lib/csv'
import { fromDateInputValue, toDateInputValue } from '../../lib/dates'
import { auth } from '../../lib/firebase'
import { parseAmount } from '../../lib/money'
import { enableNotifications, notificationStatus } from '../../lib/push'
import type { FixedExpense, IncomeFrequency, IncomeSource } from '../../lib/types'
import { BalanceSheet } from '../dashboard/Dashboard'

export function SettingsScreen() {
  return (
    <div className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <header className="mb-4">
        <h1 className="text-2xl font-bold">Settings</h1>
      </header>
      <div className="space-y-3">
        <BalanceSection />
        <IncomeSourcesSection />
        <FixedExpensesSection />
        <CategoriesSection />
        <ExclusionsSection />
        <PreferencesSection />
        <NotificationsSection />
        <ExportSection />
        <AccountSection />
      </div>
    </div>
  )
}

// ── bank balance ────────────────────────────────────────────────────────────

function BalanceSection() {
  const { settings, money } = useData()
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <SectionTitle>Bank balance</SectionTitle>
      <div className="flex items-center justify-between">
        <p className="text-lg font-semibold tabular-nums">{money(settings.actualBalance)}</p>
        <Button small variant="ghost" onClick={() => setOpen(true)}>
          Update
        </Button>
      </div>
      <BalanceSheet open={open} onClose={() => setOpen(false)} />
    </Card>
  )
}

// ── income sources (F3) ─────────────────────────────────────────────────────

const FREQ_LABELS: Record<IncomeFrequency, string> = {
  weekly: 'weekly',
  biweekly: 'biweekly',
  monthly: 'monthly',
}

function IncomeSourcesSection() {
  const { incomeSources, money } = useData()
  const [editing, setEditing] = useState<IncomeSource | 'new' | null>(null)
  return (
    <Card>
      <SectionTitle
        right={
          <button onClick={() => setEditing('new')} className="flex items-center gap-1 text-accent">
            <Plus size={14} /> Add
          </button>
        }
      >
        Income sources
      </SectionTitle>
      {incomeSources.length === 0 ? (
        <p className="text-xs text-ink2">
          Add expected income so safe-to-spend has something to budget from.
        </p>
      ) : (
        <div className="space-y-1.5">
          {incomeSources.map((s) => (
            <button
              key={s.id}
              onClick={() => setEditing(s)}
              className="flex w-full items-center justify-between text-sm"
            >
              <span>{s.name}</span>
              <span className="tabular-nums text-ink2">
                {money(s.expectedAmount)} {FREQ_LABELS[s.frequency]} <Pencil size={11} className="mb-0.5 inline" />
              </span>
            </button>
          ))}
        </div>
      )}
      {editing && (
        <IncomeSourceSheet
          key={editing === 'new' ? 'new' : editing.id}
          source={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  )
}

function IncomeSourceSheet({ source, onClose }: { source: IncomeSource | null; onClose: () => void }) {
  const { uid, toast } = useData()
  const [name, setName] = useState(source?.name ?? '')
  const [amount, setAmount] = useState(source ? String(source.expectedAmount) : '')
  const [frequency, setFrequency] = useState<IncomeFrequency>(source?.frequency ?? 'biweekly')
  const [error, setError] = useState('')

  const save = () => {
    const amt = parseAmount(amount)
    if (!name.trim()) return setError('Name it — “Paycheque” works.')
    if (!amt) return setError('Enter the expected amount.')
    saveIncomeSource(uid, { name: name.trim(), expectedAmount: amt, frequency }, source?.id)
    toast(source ? 'Income source updated' : 'Income source added')
    onClose()
  }
  const remove = () => {
    if (!source) return
    if (!window.confirm(`Remove ${source.name}?`)) return
    deleteIncomeSource(uid, source.id)
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={source ? 'Edit income source' : 'Add income source'}>
      <div className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Paycheque" className={inputClass} />
        </Field>
        <Field label="Expected amount">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputClass} />
        </Field>
        <Segmented<IncomeFrequency>
          options={[
            { value: 'weekly', label: 'Weekly' },
            { value: 'biweekly', label: 'Biweekly' },
            { value: 'monthly', label: 'Monthly' },
          ]}
          value={frequency}
          onChange={setFrequency}
        />
        {error && <p className="text-sm text-neg">{error}</p>}
        <Button onClick={save} className="w-full">
          {source ? 'Update' : 'Add'}
        </Button>
        {source && (
          <Button onClick={remove} variant="danger" className="w-full" small>
            Remove
          </Button>
        )}
      </div>
    </Sheet>
  )
}

// ── fixed expenses (F3) ─────────────────────────────────────────────────────

function FixedExpensesSection() {
  const { fixedExpenses, metrics, money } = useData()
  const [editing, setEditing] = useState<FixedExpense | 'new' | null>(null)
  return (
    <Card>
      <SectionTitle
        right={
          <button onClick={() => setEditing('new')} className="flex items-center gap-1 text-accent">
            <Plus size={14} /> Add
          </button>
        }
      >
        Fixed expenses
      </SectionTitle>
      {fixedExpenses.length === 0 ? (
        <p className="text-xs text-ink2">
          Rent, utilities, subscriptions — anything that recurs monthly. These reduce the
          discretionary budget instead of being logged as transactions.
        </p>
      ) : (
        <>
          <div className="space-y-1.5">
            {[...fixedExpenses]
              .sort((a, b) => a.dueDay - b.dueDay)
              .map((f) => (
                <button
                  key={f.id}
                  onClick={() => setEditing(f)}
                  className="flex w-full items-center justify-between text-sm"
                >
                  <span>
                    {f.name} <span className="text-xs text-ink2/70">day {f.dueDay}</span>
                  </span>
                  <span className="tabular-nums text-ink2">
                    {money(f.amount)} <Pencil size={11} className="mb-0.5 inline" />
                  </span>
                </button>
              ))}
          </div>
          <p className="mt-2 border-t border-line pt-2 text-xs text-ink2">
            {money(metrics.month.fixedMonthly)} / month total
          </p>
        </>
      )}
      {editing && (
        <FixedExpenseSheet
          key={editing === 'new' ? 'new' : editing.id}
          expense={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  )
}

function FixedExpenseSheet({ expense, onClose }: { expense: FixedExpense | null; onClose: () => void }) {
  const { uid, settings, toast } = useData()
  const [name, setName] = useState(expense?.name ?? '')
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '')
  const [dueDay, setDueDay] = useState(String(expense?.dueDay ?? 1))
  const [category, setCategory] = useState(expense?.category ?? 'Bills & Utilities')
  const [error, setError] = useState('')

  const save = () => {
    const amt = parseAmount(amount)
    const day = Math.round(Number(dueDay))
    if (!name.trim()) return setError('Give it a name.')
    if (!amt) return setError('Enter the amount.')
    if (!Number.isFinite(day) || day < 1 || day > 31) return setError('Due day must be 1–31.')
    saveFixedExpense(uid, { name: name.trim(), amount: amt, dueDay: day, category }, expense?.id)
    toast(expense ? 'Fixed expense updated' : 'Fixed expense added')
    onClose()
  }
  const remove = () => {
    if (!expense) return
    if (!window.confirm(`Remove ${expense.name}?`)) return
    deleteFixedExpense(uid, expense.id)
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={expense ? 'Edit fixed expense' : 'Add fixed expense'}>
      <div className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent" className={inputClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputClass} />
          </Field>
          <Field label="Due day">
            <input inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label="Category">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            {settings.categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {error && <p className="text-sm text-neg">{error}</p>}
        <Button onClick={save} className="w-full">
          {expense ? 'Update' : 'Add'}
        </Button>
        {expense && (
          <Button onClick={remove} variant="danger" className="w-full" small>
            Remove
          </Button>
        )}
      </div>
    </Sheet>
  )
}

// ── categories ──────────────────────────────────────────────────────────────

function CategoriesSection() {
  const { uid, settings, toast } = useData()
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [renameTo, setRenameTo] = useState('')

  const add = () => {
    const name = newName.trim()
    if (!name || settings.categories.includes(name)) return
    saveSettings(uid, { categories: [...settings.categories, name] })
    setNewName('')
  }

  const rename = () => {
    const to = renameTo.trim()
    if (!editing || !to || settings.categories.includes(to)) return
    saveSettings(uid, {
      categories: settings.categories.map((c) => (c === editing ? to : c)),
      excludedFromDiscretionary: settings.excludedFromDiscretionary.map((c) =>
        c === editing ? to : c,
      ),
    })
    toast('Renamed — existing transactions keep the old name')
    setEditing(null)
  }

  const remove = () => {
    if (!editing) return
    if (!window.confirm(`Remove “${editing}”? Existing transactions keep it.`)) return
    saveSettings(uid, {
      categories: settings.categories.filter((c) => c !== editing),
      excludedFromDiscretionary: settings.excludedFromDiscretionary.filter((c) => c !== editing),
    })
    setEditing(null)
  }

  return (
    <Card>
      <SectionTitle>Categories</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {settings.categories.map((c) => (
          <Chip
            key={c}
            selected={false}
            onClick={() => {
              setEditing(c)
              setRenameTo(c)
            }}
          >
            {c}
          </Chip>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category"
          className={inputClass}
        />
        <Button small variant="ghost" onClick={add}>
          Add
        </Button>
      </div>
      {editing && (
        <Sheet open onClose={() => setEditing(null)} title={`Edit “${editing}”`}>
          <div className="space-y-4">
            <Field label="Rename to">
              <input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} className={inputClass} />
            </Field>
            <Button onClick={rename} className="w-full">
              Rename
            </Button>
            <Button onClick={remove} variant="danger" className="w-full" small>
              Remove category
            </Button>
          </div>
        </Sheet>
      )}
    </Card>
  )
}

// ── discretionary exclusions ────────────────────────────────────────────────

function ExclusionsSection() {
  const { uid, settings } = useData()
  const toggle = (c: string) => {
    const list = settings.excludedFromDiscretionary
    saveSettings(uid, {
      excludedFromDiscretionary: list.includes(c) ? list.filter((x) => x !== c) : [...list, c],
    })
  }
  return (
    <Card>
      <SectionTitle>Excluded from safe-to-spend</SectionTitle>
      <p className="mb-2 text-xs text-ink2">
        Spending in these categories is treated as covered by fixed expenses, so it doesn’t draw
        down the daily budget.
      </p>
      <div className="flex flex-wrap gap-2">
        {settings.categories
          .filter((c) => c !== 'Income')
          .map((c) => (
            <Chip key={c} selected={settings.excludedFromDiscretionary.includes(c)} onClick={() => toggle(c)}>
              {c}
            </Chip>
          ))}
      </div>
    </Card>
  )
}

// ── preferences ─────────────────────────────────────────────────────────────

const CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'INR', 'AUD']

function PreferencesSection() {
  const { uid, settings } = useData()
  return (
    <Card>
      <SectionTitle>Preferences</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency">
          <select
            value={settings.currency}
            onChange={(e) => saveSettings(uid, { currency: e.target.value })}
            className={inputClass}
          >
            {(CURRENCIES.includes(settings.currency)
              ? CURRENCIES
              : [settings.currency, ...CURRENCIES]
            ).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Week starts on">
          <Segmented<'Sunday' | 'Monday'>
            options={[
              { value: 'Sunday', label: 'Sun' },
              { value: 'Monday', label: 'Mon' },
            ]}
            value={settings.weekStartsOn}
            onChange={(v) => saveSettings(uid, { weekStartsOn: v })}
          />
        </Field>
      </div>
    </Card>
  )
}

// ── notifications ───────────────────────────────────────────────────────────

function NotificationsSection() {
  const { uid } = useData()
  const [status, setStatus] = useState(notificationStatus)
  return (
    <Card>
      <SectionTitle>Notifications</SectionTitle>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-ink2">
          <Bell size={16} className={status === 'granted' ? 'text-accent' : ''} />
          {status === 'granted' && 'Enabled'}
          {status === 'default' && 'Not enabled yet'}
          {status === 'denied' && 'Blocked — allow in iOS Settings → ClearSpend'}
          {status === 'unsupported' && 'Needs the app installed to the home screen'}
        </p>
        {status === 'default' && (
          <Button small onClick={() => void enableNotifications((t) => addFcmToken(uid, t)).then(setStatus)}>
            Enable
          </Button>
        )}
      </div>
      <p className="mt-2 text-[10px] text-ink2/70">
        Best-effort: warnings always show as banners in the app either way.
      </p>
    </Card>
  )
}

// ── CSV export (F15) ────────────────────────────────────────────────────────

function ExportSection() {
  const { transactions, cards, toast } = useData()
  const [from, setFrom] = useState(() => toDateInputValue(startOfMonth(new Date())))
  const [to, setTo] = useState(() => toDateInputValue(new Date()))

  const exportCsv = () => {
    const fromD = fromDateInputValue(from)
    const toD = fromDateInputValue(to)
    if (!fromD || !toD) return
    const toEnd = new Date(toD.getFullYear(), toD.getMonth(), toD.getDate(), 23, 59, 59)
    const rows = transactions.filter((tx) => tx.date >= fromD && tx.date <= toEnd)
    void shareOrDownload(`clearspend-${from}-to-${to}.csv`, transactionsToCsv(rows, cards))
    toast(`Exported ${rows.length} transaction${rows.length === 1 ? '' : 's'}`)
  }

  return (
    <Card>
      <SectionTitle>Export</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
        </Field>
        <Field label="To">
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Button small variant="ghost" className="mt-3 flex w-full items-center justify-center gap-2" onClick={exportCsv}>
        <Download size={16} /> Export CSV
      </Button>
    </Card>
  )
}

// ── account ─────────────────────────────────────────────────────────────────

function AccountSection() {
  const { uid, toast } = useData()
  const email = auth.currentUser?.email ?? ''
  return (
    <Card>
      <SectionTitle>Account</SectionTitle>
      <p className="text-sm">{email}</p>
      <button
        onClick={() => {
          void navigator.clipboard?.writeText(uid)
          toast('UID copied')
        }}
        className="mt-1 flex items-center gap-1.5 text-xs text-ink2"
      >
        <Copy size={12} /> {uid}
      </button>
      <Button
        small
        variant="danger"
        className="mt-3 flex w-full items-center justify-center gap-2"
        onClick={() => void signOut(auth)}
      >
        <LogOut size={16} /> Sign out
      </Button>
      <p className="mt-3 text-center text-[10px] text-ink2/60">
        ClearSpend v{format(new Date(2026, 6, 16), 'yyyy.MM')} · single-user build
      </p>
    </Card>
  )
}
