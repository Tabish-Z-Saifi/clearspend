import { format } from 'date-fns'
import type { CardDoc, Transaction } from './types'

function esc(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export function transactionsToCsv(transactions: Transaction[], cards: CardDoc[]): string {
  const cardName = (id: string | null) =>
    id ? (cards.find((c) => c.id === id)?.name ?? 'Unknown card') : ''
  const header = [
    'Date',
    'Type',
    'Amount',
    'Category',
    'Need/Want',
    'Method',
    'Card',
    'Pays down card',
    'Cycle',
    'Note',
  ]
  const rows = transactions.map((tx) =>
    [
      format(tx.date, 'yyyy-MM-dd'),
      tx.type,
      tx.amount.toFixed(2),
      tx.category,
      tx.needOrWant ?? '',
      tx.paymentMethod,
      cardName(tx.cardId),
      cardName(tx.paysCardId),
      tx.cycleId ?? '',
      tx.note,
    ]
      .map(esc)
      .join(','),
  )
  return [header.join(','), ...rows].join('\n')
}

/** iOS PWAs handle the share sheet better than anchor downloads, so try it first. */
export async function shareOrDownload(filename: string, content: string): Promise<void> {
  const blob = new Blob([content], { type: 'text/csv' })
  const file = new File([blob], filename, { type: 'text/csv' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return // user closed the sheet
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
