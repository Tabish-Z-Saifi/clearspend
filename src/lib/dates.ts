import { format } from 'date-fns'

/**
 * Transaction dates are stored at local noon so timezone wobble can never
 * shift them across a day boundary.
 */
export const atNoon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12)

export const monthKeyOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

export const toDateInputValue = (d: Date) => format(d, 'yyyy-MM-dd')

export function fromDateInputValue(s: string): Date | null {
  const [y, m, d] = s.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d, 12)
}

export const weekStartsOnIndex = (w: 'Sunday' | 'Monday'): 0 | 1 => (w === 'Monday' ? 1 : 0)
