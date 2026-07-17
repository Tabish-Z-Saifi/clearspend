// Push is a best-effort bonus layer (F12): banners in the app are the channel
// that must always work, so every failure here degrades silently.
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging'
import { app } from './firebase'
import { VAPID_KEY } from './firebaseConfig'

export type PushStatus = NotificationPermission | 'unsupported'

export function notificationStatus(): PushStatus {
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ])
}

/**
 * Registers an FCM token so a future sender (Cloud Function, console test
 * message) can reach this device. GitHub Pages itself has no server to
 * originate pushes, so nothing in the app depends on this succeeding.
 */
export async function registerFcmToken(onToken: (token: string) => void | Promise<void>) {
  try {
    if (!VAPID_KEY || !('serviceWorker' in navigator)) return
    if (!(await isSupported())) return
    const registration = await withTimeout(navigator.serviceWorker.ready, 5000)
    const token = await getToken(getMessaging(app), {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration,
    })
    if (token) await onToken(token)
  } catch {
    // silent by design
  }
}

/** Must be called from a user gesture — iOS refuses the prompt otherwise. */
export async function enableNotifications(
  onToken: (token: string) => void | Promise<void>,
): Promise<PushStatus> {
  if (!('Notification' in window)) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission === 'granted') void registerFcmToken(onToken)
  return permission
}

/** Foreground FCM messages don't display on their own; surface them in-app. */
export function listenForegroundMessages(cb: (title: string, body: string) => void): () => void {
  let unsubscribe = () => {}
  void isSupported()
    .then((ok) => {
      if (!ok) return
      unsubscribe = onMessage(getMessaging(app), (payload) => {
        cb(payload.notification?.title ?? 'ClearSpend', payload.notification?.body ?? '')
      })
    })
    .catch(() => {})
  return () => unsubscribe()
}

/** OS-level notification fired locally when the app detects a warning. */
export async function showLocalNotification(title: string, body: string, tag: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    const registration =
      'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
    if (registration) {
      await registration.showNotification(title, {
        body,
        tag,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
      })
    } else {
      new Notification(title, { body, tag })
    }
  } catch {
    // silent by design
  }
}
