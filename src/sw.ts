/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { initializeApp } from 'firebase/app'
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw'
import { firebaseConfig } from './lib/firebaseConfig'

declare let self: ServiceWorkerGlobalScope

self.skipWaiting()
clientsClaim()

// App-shell precache: every hashed build asset, served cache-first so the
// installed app opens instantly and fully offline.
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))

// Best-effort FCM: displays pushes that arrive while the app is closed.
// Wrapped so an unsupported environment never breaks the app shell above.
try {
  const messaging = getMessaging(initializeApp(firebaseConfig))
  onBackgroundMessage(messaging, (payload) => {
    void self.registration.showNotification(payload.notification?.title ?? 'ClearSpend', {
      body: payload.notification?.body ?? '',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: payload.messageId ?? 'clearspend',
    })
  })
} catch {
  // push unavailable here — in-app banners remain the reliable channel
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (windows[0]) await windows[0].focus()
      else await self.clients.openWindow('./')
    })(),
  )
})
