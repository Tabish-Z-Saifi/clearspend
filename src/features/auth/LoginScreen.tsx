import { signInWithEmailAndPassword } from 'firebase/auth'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Field, inputClass } from '../../components/ui'
import { auth } from '../../lib/firebase'

function friendlyError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Wrong email or password.'
    case 'auth/too-many-requests':
      return 'Too many attempts — wait a minute and try again.'
    case 'auth/network-request-failed':
      return 'No connection. The first sign-in needs to be online.'
    default:
      return 'Sign-in failed. Try again.'
  }
}

export function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (err) {
      const code = err instanceof Error && 'code' in err ? String(err.code) : ''
      setError(friendlyError(code))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 pb-16">
      <div className="mb-8 flex flex-col items-center gap-3">
        <svg viewBox="0 0 1024 1024" className="h-16 w-16 rounded-2xl border border-line bg-surface p-3">
          <g fill="none" stroke="#14E1B0" strokeWidth="84" strokeLinecap="round" strokeLinejoin="round">
            <path d="M 232 664 L 448 448 L 576 576 L 792 360" />
            <path d="M 648 360 L 792 360 L 792 504" />
          </g>
        </svg>
        <h1 className="text-2xl font-bold">ClearSpend</h1>
      </div>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label="Email">
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
            required
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            required
          />
        </Field>
        {error && <p className="text-sm text-neg">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-xs text-ink2/70">
        Single-user app — the account is managed in the Firebase console, not here.
      </p>
    </div>
  )
}
