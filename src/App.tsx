import { useState } from 'react'
import { DataProvider } from './data/DataProvider'
import { useAuthUser } from './data/useAuth'
import { LoginScreen } from './features/auth/LoginScreen'
import { CardsScreen } from './features/cards/CardsScreen'
import { Dashboard } from './features/dashboard/Dashboard'
import { LedgerScreen } from './features/ledger/LedgerScreen'
import { QuickAddSheet } from './features/quickadd/QuickAddSheet'
import { SettingsScreen } from './features/settings/SettingsScreen'
import { TabBar, type TabId } from './features/shell/TabBar'

export default function App() {
  const { user, initializing } = useAuthUser()

  if (initializing) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    )
  }
  if (!user) return <LoginScreen />

  return (
    <DataProvider uid={user.uid}>
      <Shell />
    </DataProvider>
  )
}

function Shell() {
  const [tab, setTab] = useState<TabId>('dashboard')
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [quickAddPrefill, setQuickAddPrefill] = useState<number | null>(null)
  const [quickAddKey, setQuickAddKey] = useState(0)

  const openQuickAdd = (amount?: number) => {
    setQuickAddPrefill(amount ?? null)
    setQuickAddKey((k) => k + 1) // fresh form state every open
    setQuickAddOpen(true)
  }

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-32">
      {tab === 'dashboard' && (
        <Dashboard onOpenCards={() => setTab('cards')} onLogAmount={openQuickAdd} />
      )}
      {tab === 'ledger' && <LedgerScreen />}
      {tab === 'cards' && <CardsScreen />}
      {tab === 'settings' && <SettingsScreen />}
      <TabBar tab={tab} onTab={setTab} onQuickAdd={() => openQuickAdd()} />
      <QuickAddSheet
        key={quickAddKey}
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        prefillAmount={quickAddPrefill}
      />
    </div>
  )
}
