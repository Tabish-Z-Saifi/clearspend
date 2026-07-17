import { CreditCard, LayoutDashboard, Plus, ReceiptText, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type TabId = 'dashboard' | 'ledger' | 'cards' | 'settings'

function Tab({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: LucideIcon
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium ${
        active ? 'text-accent' : 'text-ink2'
      }`}
    >
      <Icon size={22} strokeWidth={active ? 2.4 : 2} />
      {label}
    </button>
  )
}

export function TabBar({
  tab,
  onTab,
  onQuickAdd,
}: {
  tab: TabId
  onTab: (t: TabId) => void
  onQuickAdd: () => void
}) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/90 backdrop-blur">
      <div className="mx-auto grid max-w-md grid-cols-5 items-center px-2 pb-[env(safe-area-inset-bottom)]">
        <Tab icon={LayoutDashboard} label="Home" active={tab === 'dashboard'} onClick={() => onTab('dashboard')} />
        <Tab icon={ReceiptText} label="Ledger" active={tab === 'ledger'} onClick={() => onTab('ledger')} />
        <button
          onClick={onQuickAdd}
          aria-label="Add transaction"
          className="mx-auto -mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-[#04120D] shadow-lg shadow-accent/25 transition active:scale-95"
        >
          <Plus size={28} strokeWidth={2.5} />
        </button>
        <Tab icon={CreditCard} label="Cards" active={tab === 'cards'} onClick={() => onTab('cards')} />
        <Tab icon={Settings2} label="Settings" active={tab === 'settings'} onClick={() => onTab('settings')} />
      </div>
    </nav>
  )
}
