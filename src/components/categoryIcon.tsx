import {
  Banknote,
  Car,
  Clapperboard,
  HeartPulse,
  Landmark,
  Repeat,
  Shapes,
  ShoppingBag,
  ShoppingCart,
  Tag,
  UtensilsCrossed,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  Groceries: ShoppingCart,
  'Dining & Takeout': UtensilsCrossed,
  Transportation: Car,
  'Bills & Utilities': Zap,
  Subscriptions: Repeat,
  Shopping: ShoppingBag,
  Entertainment: Clapperboard,
  Health: HeartPulse,
  'Debt Payment': Landmark,
  Income: Banknote,
  Other: Shapes,
}

export function iconFor(category: string): LucideIcon {
  return ICONS[category] ?? Tag
}

export function CategoryIcon({ category, size = 18 }: { category: string; size?: number }) {
  const Icon = iconFor(category)
  return <Icon size={size} />
}
