export const round2 = (n: number) => Math.round(n * 100) / 100

const formatters = new Map<string, Intl.NumberFormat>()

function formatter(currency: string, decimals: number): Intl.NumberFormat {
  const key = `${currency}:${decimals}`
  let f = formatters.get(key)
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    } catch {
      f = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'CAD',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    }
    formatters.set(key, f)
  }
  return f
}

export function fmtMoney(
  n: number,
  currency: string,
  opts?: { decimals?: number; sign?: boolean },
): string {
  const decimals = opts?.decimals ?? 2
  const value = Math.abs(n) < 0.005 ? 0 : n // avoid rendering "-$0.00"
  const s = formatter(currency, decimals).format(value)
  return opts?.sign && value > 0 ? `+${s}` : s
}

/** Whole dollars once the number is big enough that cents are noise. */
export function fmtCompact(n: number, currency: string, opts?: { sign?: boolean }): string {
  return fmtMoney(n, currency, { decimals: Math.abs(n) >= 1000 ? 0 : 2, sign: opts?.sign })
}

export function parseAmount(raw: string): number | null {
  const n = Number.parseFloat(raw.replace(/,/g, '.').replace(/[^\d.-]/g, ''))
  if (!Number.isFinite(n) || n <= 0) return null
  return round2(n)
}
