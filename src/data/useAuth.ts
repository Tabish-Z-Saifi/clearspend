import { onAuthStateChanged, type User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { auth } from '../lib/firebase'

export function useAuthUser() {
  const [state, setState] = useState<{ user: User | null; initializing: boolean }>({
    user: null,
    initializing: true,
  })
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ user, initializing: false })), [])
  return state
}
