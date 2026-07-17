// Firebase web-app config. Safe to commit: these values only identify the
// project — access control lives entirely in firestore.rules, which lock the
// database to a single hardcoded UID.
export const firebaseConfig = {
  apiKey: 'AIzaSyDZTQNXlhl-rqygkZc5HaYGK4LNxXYNf3g',
  authDomain: 'clearspend-f1951.firebaseapp.com',
  projectId: 'clearspend-f1951',
  storageBucket: 'clearspend-f1951.firebasestorage.app',
  messagingSenderId: '196698960339',
  appId: '1:196698960339:web:510e39bd1f5b4b5cda7f26',
  measurementId: 'G-JZ9970L1QP',
}

// Web Push certificate public key (Firebase console → Cloud Messaging →
// Web Push certificates). Leave empty to skip FCM token registration.
export const VAPID_KEY =
  'BJNNLZ_vUkqZRXNQ_tGe_GtPl0Km50pnTmLp0sqUvdf5EWe0TSOSwRLw0dPYj3R_GPC1Z8Rh-NzHBsRHWtABgsA'
