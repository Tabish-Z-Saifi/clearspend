// Every Firestore write goes through here.
//
// Writes are deliberately fire-and-forget (`commit` below): with offline
// persistence enabled, the local cache applies the change instantly and the
// promise only resolves after the SERVER acknowledges — awaiting it would
// hang the UI exactly in the offline situations F14 exists for.
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { assignCycleKey, expectedCloseDate, nextCycleKey, parseCycleKey } from '../lib/cycles'
import type { CycleMap } from '../lib/cycles'
import { atNoon } from '../lib/dates'
import { db } from '../lib/firebase'
import { toCycleMap } from '../lib/metrics'
import { DEFAULT_SETTINGS } from '../lib/types'
import type {
  CardDoc,
  Cycle,
  IncomeFrequency,
  NeedOrWant,
  PayMethod,
  Transaction,
  TxType,
  UserSettings,
} from '../lib/types'

const userDoc = (uid: string) => doc(db, 'users', uid)
const txCol = (uid: string) => collection(db, 'users', uid, 'transactions')
const txDoc = (uid: string, id: string) => doc(db, 'users', uid, 'transactions', id)
const cardsCol = (uid: string) => collection(db, 'users', uid, 'cards')
const cardDoc = (uid: string, id: string) => doc(db, 'users', uid, 'cards', id)
const cycleDoc = (uid: string, cardId: string, key: string) =>
  doc(db, 'users', uid, 'cards', cardId, 'cycles', key)
const fixedCol = (uid: string) => collection(db, 'users', uid, 'fixedExpenses')
const fixedDoc = (uid: string, id: string) => doc(db, 'users', uid, 'fixedExpenses', id)
const incomeCol = (uid: string) => collection(db, 'users', uid, 'incomeSources')
const incomeDoc = (uid: string, id: string) => doc(db, 'users', uid, 'incomeSources', id)

const commit = (p: Promise<unknown>, what: string) => {
  p.catch((err) => console.error(`ClearSpend write failed (${what})`, err))
}

// ── settings ────────────────────────────────────────────────────────────────

export async function ensureUserDoc(uid: string): Promise<void> {
  const snap = await getDoc(userDoc(uid))
  if (!snap.exists()) {
    await setDoc(userDoc(uid), { ...DEFAULT_SETTINGS, createdAt: Timestamp.now() })
  }
}

export function saveSettings(uid: string, patch: Partial<Omit<UserSettings, 'actualBalanceUpdatedAt'>>) {
  commit(setDoc(userDoc(uid), patch, { merge: true }), 'settings')
}

export function setActualBalance(uid: string, amount: number) {
  commit(
    setDoc(
      userDoc(uid),
      { actualBalance: amount, actualBalanceUpdatedAt: Timestamp.now() },
      { merge: true },
    ),
    'balance',
  )
}

export function addFcmToken(uid: string, token: string) {
  commit(setDoc(userDoc(uid), { fcmTokens: arrayUnion(token) }, { merge: true }), 'fcm token')
}

// ── transactions ────────────────────────────────────────────────────────────

export interface TxInput {
  date: Date
  amount: number
  type: TxType
  category: string
  needOrWant: NeedOrWant
  paymentMethod: PayMethod
  cardId: string | null
  paysCardId: string | null
  note: string
}

function cycleIdFor(
  input: TxInput,
  cards: CardDoc[],
  cyclesByCard: Record<string, Record<string, Cycle>>,
): string | null {
  if (input.paymentMethod !== 'credit' || !input.cardId) return null
  const card = cards.find((c) => c.id === input.cardId)
  if (!card) return null
  return assignCycleKey(atNoon(input.date), card.expectedClosingDay, toCycleMap(cyclesByCard[card.id]))
}

function serializeTx(input: TxInput, cycleId: string | null) {
  const credit = input.paymentMethod === 'credit'
  return {
    date: Timestamp.fromDate(atNoon(input.date)),
    amount: input.amount,
    type: input.type,
    category: input.category,
    needOrWant: input.type === 'income' ? null : input.needOrWant,
    paymentMethod: input.paymentMethod,
    cardId: credit ? input.cardId : null,
    cycleId,
    paysCardId: credit ? null : input.paysCardId,
    note: input.note.trim(),
  }
}

export function addTransaction(
  uid: string,
  input: TxInput,
  cards: CardDoc[],
  cyclesByCard: Record<string, Record<string, Cycle>>,
) {
  const data = serializeTx(input, cycleIdFor(input, cards, cyclesByCard))
  commit(addDoc(txCol(uid), { ...data, createdAt: Timestamp.now() }), 'add transaction')
}

export function updateTransaction(
  uid: string,
  id: string,
  input: TxInput,
  cards: CardDoc[],
  cyclesByCard: Record<string, Record<string, Cycle>>,
) {
  commit(
    updateDoc(txDoc(uid, id), serializeTx(input, cycleIdFor(input, cards, cyclesByCard))),
    'update transaction',
  )
}

export function deleteTransaction(uid: string, id: string) {
  commit(deleteDoc(txDoc(uid, id)), 'delete transaction')
}

// ── cards & cycles ──────────────────────────────────────────────────────────

export interface CardInput {
  name: string
  expectedClosingDay: number
  apr: number | null
  creditLimit: number | null
  startingBalance: number
}

export function saveCard(uid: string, input: CardInput, id?: string) {
  if (id) commit(updateDoc(cardDoc(uid, id), { ...input }), 'update card')
  else commit(addDoc(cardsCol(uid), { ...input, createdAt: Timestamp.now() }), 'add card')
}

/** Removes the card and its cycle history. Its transactions stay in the ledger. */
export function deleteCard(uid: string, id: string, cycleKeys: string[]) {
  const batch = writeBatch(db)
  for (const key of cycleKeys) batch.delete(cycleDoc(uid, id, key))
  batch.delete(cardDoc(uid, id))
  commit(batch.commit(), 'delete card')
}

export interface ReconcileResult {
  reassigned: number
  newClosingDay: number | null // set when the card's expected closing day shifted
}

/**
 * Statement reconciliation (F7): record the real close date and total, mark
 * the cycle confirmed, re-bucket the transactions the date shift affects, and
 * teach the card its new expected closing day.
 */
export function reconcileCycle(
  uid: string,
  card: CardDoc,
  cycleKeyStr: string,
  actualCloseDate: Date,
  statementTotal: number,
  transactions: Transaction[],
  cyclesForCard: Record<string, Cycle> | undefined,
): ReconcileResult {
  const batch = writeBatch(db)
  const { year, monthIndex } = parseCycleKey(cycleKeyStr)

  batch.set(
    cycleDoc(uid, card.id, cycleKeyStr),
    {
      expectedCloseDate: Timestamp.fromDate(
        expectedCloseDate(year, monthIndex, card.expectedClosingDay),
      ),
      actualCloseDate: Timestamp.fromDate(atNoon(actualCloseDate)),
      confirmed: true,
      statementTotal,
    },
    { merge: true },
  )

  // Only the boundary between this cycle and the next moved, so only
  // transactions currently in one of those two buckets can change.
  const updated: CycleMap = {
    ...toCycleMap(cyclesForCard),
    [cycleKeyStr]: { actualCloseDate: atNoon(actualCloseDate), confirmed: true },
  }
  const nextKey = nextCycleKey(cycleKeyStr)
  let reassigned = 0
  for (const tx of transactions) {
    if (tx.cardId !== card.id || !tx.cycleId) continue
    if (tx.cycleId !== cycleKeyStr && tx.cycleId !== nextKey) continue
    const newKey = assignCycleKey(tx.date, card.expectedClosingDay, updated)
    if (newKey !== tx.cycleId) {
      batch.update(txDoc(uid, tx.id), { cycleId: newKey })
      reassigned += 1
    }
  }

  const newDay = actualCloseDate.getDate()
  const dayChanged = newDay !== card.expectedClosingDay
  if (dayChanged) batch.update(cardDoc(uid, card.id), { expectedClosingDay: newDay })

  commit(batch.commit(), 'reconcile cycle')
  return { reassigned, newClosingDay: dayChanged ? newDay : null }
}

// ── recurring items (F3) ────────────────────────────────────────────────────

export interface FixedExpenseInput {
  name: string
  amount: number
  dueDay: number
  category: string
}

export function saveFixedExpense(uid: string, input: FixedExpenseInput, id?: string) {
  if (id) commit(updateDoc(fixedDoc(uid, id), { ...input }), 'update fixed expense')
  else commit(addDoc(fixedCol(uid), { ...input }), 'add fixed expense')
}

export function deleteFixedExpense(uid: string, id: string) {
  commit(deleteDoc(fixedDoc(uid, id)), 'delete fixed expense')
}

export interface IncomeSourceInput {
  name: string
  expectedAmount: number
  frequency: IncomeFrequency
}

export function saveIncomeSource(uid: string, input: IncomeSourceInput, id?: string) {
  if (id) commit(updateDoc(incomeDoc(uid, id), { ...input }), 'update income source')
  else commit(addDoc(incomeCol(uid), { ...input }), 'add income source')
}

export function deleteIncomeSource(uid: string, id: string) {
  commit(deleteDoc(incomeDoc(uid, id)), 'delete income source')
}
