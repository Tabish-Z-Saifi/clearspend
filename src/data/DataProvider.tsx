import { signOut } from 'firebase/auth'
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  type DocumentData,
  type FirestoreError,
} from 'firebase/firestore'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { auth, db } from '../lib/firebase'
import { computeMetrics, type Metrics } from '../lib/metrics'
import { fmtCompact, fmtMoney } from '../lib/money'
import { listenForegroundMessages, showLocalNotification } from '../lib/push'
import { DEFAULT_CATEGORIES, DEFAULT_EXCLUDED } from '../lib/types'
import type {
  CardDoc,
  Cycle,
  FixedExpense,
  IncomeSource,
  Transaction,
  UserSettings,
} from '../lib/types'
import { ensureUserDoc } from './ops'

// ── parsing (Firestore doc → typed model, Timestamp → Date) ────────────────

const asDate = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : null)

function parseTx(id: string, d: DocumentData): Transaction {
  return {
    id,
    date: asDate(d.date) ?? new Date(),
    amount: Number(d.amount ?? 0),
    type: d.type === 'income' ? 'income' : 'expense',
    category: String(d.category ?? 'Other'),
    needOrWant: d.needOrWant === 'need' || d.needOrWant === 'want' ? d.needOrWant : null,
    paymentMethod:
      d.paymentMethod === 'cash' || d.paymentMethod === 'credit' ? d.paymentMethod : 'debit',
    cardId: typeof d.cardId === 'string' ? d.cardId : null,
    cycleId: typeof d.cycleId === 'string' ? d.cycleId : null,
    paysCardId: typeof d.paysCardId === 'string' ? d.paysCardId : null,
    note: String(d.note ?? ''),
    createdAt: asDate(d.createdAt) ?? new Date(),
  }
}

function parseCard(id: string, d: DocumentData): CardDoc {
  return {
    id,
    name: String(d.name ?? 'Card'),
    expectedClosingDay: Math.min(31, Math.max(1, Number(d.expectedClosingDay ?? 28))),
    apr: typeof d.apr === 'number' ? d.apr : null,
    creditLimit: typeof d.creditLimit === 'number' ? d.creditLimit : null,
    startingBalance: Number(d.startingBalance ?? 0),
    createdAt: asDate(d.createdAt) ?? new Date(),
  }
}

function parseCycle(id: string, d: DocumentData): Cycle {
  return {
    id,
    expectedCloseDate: asDate(d.expectedCloseDate) ?? new Date(),
    actualCloseDate: asDate(d.actualCloseDate),
    confirmed: d.confirmed === true,
    statementTotal: typeof d.statementTotal === 'number' ? d.statementTotal : null,
  }
}

function parseFixed(id: string, d: DocumentData): FixedExpense {
  return {
    id,
    name: String(d.name ?? ''),
    amount: Number(d.amount ?? 0),
    dueDay: Math.min(31, Math.max(1, Number(d.dueDay ?? 1))),
    category: String(d.category ?? 'Bills & Utilities'),
  }
}

function parseIncome(id: string, d: DocumentData): IncomeSource {
  return {
    id,
    name: String(d.name ?? ''),
    expectedAmount: Number(d.expectedAmount ?? 0),
    frequency:
      d.frequency === 'weekly' || d.frequency === 'biweekly' ? d.frequency : 'monthly',
  }
}

function parseSettings(d: DocumentData): UserSettings {
  return {
    currency: typeof d.currency === 'string' ? d.currency : 'CAD',
    categories: Array.isArray(d.categories) ? d.categories.map(String) : DEFAULT_CATEGORIES,
    weekStartsOn: d.weekStartsOn === 'Monday' ? 'Monday' : 'Sunday',
    excludedFromDiscretionary: Array.isArray(d.excludedFromDiscretionary)
      ? d.excludedFromDiscretionary.map(String)
      : DEFAULT_EXCLUDED,
    actualBalance: Number(d.actualBalance ?? 0),
    actualBalanceUpdatedAt: asDate(d.actualBalanceUpdatedAt),
  }
}

// ── context ─────────────────────────────────────────────────────────────────

interface DataContextValue {
  uid: string
  settings: UserSettings
  transactions: Transaction[]
  cards: CardDoc[]
  cyclesByCard: Record<string, Record<string, Cycle>>
  fixedExpenses: FixedExpense[]
  incomeSources: IncomeSource[]
  metrics: Metrics
  money: (n: number, opts?: { decimals?: number; sign?: boolean }) => string
  moneyCompact: (n: number, opts?: { sign?: boolean }) => string
  toast: (msg: string) => void
}

const DataContext = createContext<DataContextValue | null>(null)

export function useData(): DataContextValue {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}

export function DataProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [transactions, setTransactions] = useState<Transaction[] | null>(null)
  const [cards, setCards] = useState<CardDoc[] | null>(null)
  const [cyclesByCard, setCyclesByCard] = useState<Record<string, Record<string, Cycle>>>({})
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[] | null>(null)
  const [incomeSources, setIncomeSources] = useState<IncomeSource[] | null>(null)
  const [rulesError, setRulesError] = useState(false)
  const [toastMsg, setToastMsg] = useState<{ text: string; key: number } | null>(null)
  const seeded = useRef(false)

  const onError = (what: string) => (err: FirestoreError) => {
    if (err.code === 'permission-denied') setRulesError(true)
    else console.error(`ClearSpend subscription failed (${what})`, err)
  }

  useEffect(() => {
    return onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) {
          setSettings(parseSettings({}))
          if (!seeded.current) {
            seeded.current = true
            ensureUserDoc(uid).catch((err) => console.error('seeding user doc failed', err))
          }
          return
        }
        setSettings(parseSettings(snap.data()))
      },
      onError('settings'),
    )
  }, [uid])

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'users', uid, 'transactions'), orderBy('date', 'desc')),
      (snap) => {
        const txs = snap.docs.map((d) => parseTx(d.id, d.data()))
        // orderBy handles the date; break same-day ties by entry time
        txs.sort(
          (a, b) => b.date.getTime() - a.date.getTime() || b.createdAt.getTime() - a.createdAt.getTime(),
        )
        setTransactions(txs)
      },
      onError('transactions'),
    )
  }, [uid])

  useEffect(() => {
    return onSnapshot(
      collection(db, 'users', uid, 'cards'),
      (snap) => setCards(snap.docs.map((d) => parseCard(d.id, d.data()))),
      onError('cards'),
    )
  }, [uid])

  useEffect(() => {
    return onSnapshot(
      collection(db, 'users', uid, 'fixedExpenses'),
      (snap) => setFixedExpenses(snap.docs.map((d) => parseFixed(d.id, d.data()))),
      onError('fixedExpenses'),
    )
  }, [uid])

  useEffect(() => {
    return onSnapshot(
      collection(db, 'users', uid, 'incomeSources'),
      (snap) => setIncomeSources(snap.docs.map((d) => parseIncome(d.id, d.data()))),
      onError('incomeSources'),
    )
  }, [uid])

  // one cycles subscription per card
  const cardIds = useMemo(() => (cards ?? []).map((c) => c.id).sort().join(','), [cards])
  useEffect(() => {
    const ids = cardIds ? cardIds.split(',') : []
    setCyclesByCard((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => ids.includes(id))),
    )
    const unsubs = ids.map((cardId) =>
      onSnapshot(
        collection(db, 'users', uid, 'cards', cardId, 'cycles'),
        (snap) => {
          setCyclesByCard((prev) => ({
            ...prev,
            [cardId]: Object.fromEntries(snap.docs.map((d) => [d.id, parseCycle(d.id, d.data())])),
          }))
        },
        onError(`cycles/${cardId}`),
      ),
    )
    return () => unsubs.forEach((u) => u())
  }, [uid, cardIds])

  // "today" refreshes when the PWA is foregrounded again, so day-based math
  // never uses yesterday's date after sitting in the app switcher overnight
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const refresh = () => setNow(new Date())
    document.addEventListener('visibilitychange', refresh)
    const interval = setInterval(refresh, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(interval)
    }
  }, [])

  const ready =
    settings !== null &&
    transactions !== null &&
    cards !== null &&
    fixedExpenses !== null &&
    incomeSources !== null

  const metrics = useMemo(
    () =>
      ready
        ? computeMetrics({
            settings,
            transactions,
            cards,
            cyclesByCard,
            fixedExpenses,
            incomeSources,
            now,
          })
        : null,
    [ready, settings, transactions, cards, cyclesByCard, fixedExpenses, incomeSources, now],
  )

  // F12 push: fire an OS notification when a warning turns newly active
  const warningsKey = metrics?.warnings.map((w) => w.id).join('|') ?? null
  useEffect(() => {
    if (!metrics) return
    const previous: string[] = JSON.parse(localStorage.getItem('cs-warned-active') ?? '[]')
    for (const w of metrics.warnings) {
      if (!previous.includes(w.id)) void showLocalNotification(w.title, w.body, w.id)
    }
    localStorage.setItem('cs-warned-active', JSON.stringify(metrics.warnings.map((w) => w.id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warningsKey])

  const toast = (text: string) => setToastMsg({ text, key: Date.now() })
  useEffect(() => {
    if (!toastMsg) return
    const t = setTimeout(() => setToastMsg(null), 2600)
    return () => clearTimeout(t)
  }, [toastMsg])

  useEffect(() => listenForegroundMessages((title, body) => toast(`${title} — ${body}`)), [])

  if (rulesError) return <RulesGate />
  if (!ready || !metrics) return <Splash />

  const currency = settings.currency
  const value: DataContextValue = {
    uid,
    settings,
    transactions,
    cards,
    cyclesByCard,
    fixedExpenses,
    incomeSources,
    metrics,
    money: (n, opts) => fmtMoney(n, currency, opts),
    moneyCompact: (n, opts) => fmtCompact(n, currency, opts),
    toast,
  }

  return (
    <DataContext.Provider value={value}>
      {children}
      {toastMsg && (
        <div
          key={toastMsg.key}
          className="animate-fade-in fixed bottom-28 left-1/2 z-[60] max-w-[90vw] -translate-x-1/2 rounded-full border border-line bg-raised px-4 py-2 text-sm shadow-lg"
        >
          {toastMsg.text}
        </div>
      )}
    </DataContext.Provider>
  )
}

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
    </div>
  )
}

/** Shown when Firestore denies access — the rules haven't been published yet. */
function RulesGate() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 text-ink">
      <h1 className="text-xl font-bold">One setup step left</h1>
      <p className="text-sm text-ink2">
        Firestore denied access, which almost always means the security rules haven’t been
        published yet (or you signed in with a different account than the one the rules allow).
      </p>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-ink2">
        <li>Open the Firebase console → Firestore Database → Rules</li>
        <li>
          Paste the contents of <span className="text-ink">firestore.rules</span> from this app’s
          repository
        </li>
        <li>Press Publish, then come back and tap retry</li>
      </ol>
      <button
        onClick={() => window.location.reload()}
        className="mt-2 rounded-xl bg-accent px-4 py-3 font-semibold text-[#04120D]"
      >
        Retry
      </button>
      <button onClick={() => void signOut(auth)} className="text-sm text-ink2 underline">
        Sign out
      </button>
    </div>
  )
}
