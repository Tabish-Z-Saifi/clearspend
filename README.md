# ClearSpend

Personal finance tracker for exactly one user (you), built to live on an iPhone
home screen as an installed PWA. React + Vite + Tailwind, Firebase
(Firestore / Auth / Cloud Messaging), deployed to GitHub Pages.

There is deliberately **no sign-up flow**: the single account is created by
hand in the Firebase console, and the Firestore rules are hardcoded to that
account's UID. The Firebase config in `src/lib/firebaseConfig.ts` is a public
client identifier, not a secret — the rules are the lock.

## One-time setup

1. **Publish the security rules.** Firebase console → Firestore Database →
   Rules → paste the contents of [`firestore.rules`](firestore.rules) →
   Publish. Until this is done the app shows a "one setup step left" screen.
2. **Auth user.** Created manually in Firebase console → Authentication
   (email/password provider). The UID inside `firestore.rules` must match it.
3. **Web push certificate** (optional). Console → Project settings → Cloud
   Messaging → Web Push certificates. The public key lives in
   `src/lib/firebaseConfig.ts` as `VAPID_KEY`; leave it empty to skip FCM.

## Development

```bash
npm install
npm run dev        # dev server (no service worker)
npm run build      # typecheck + production build into dist/
npm run preview    # serve the built app locally
npm run icons      # regenerate public/icons/ from the inline SVG mark
```

## Deployment (GitHub Pages)

Pushing to `main` runs `.github/workflows/deploy.yml`, which builds and
publishes `dist/` to GitHub Pages. Repo settings → Pages → Source must be set
to **GitHub Actions** (one-time). The Vite base is `'./'`, so the app works
under any repo name.

## Install on iPhone

Open the Pages URL in Safari → Share → **Add to Home Screen**. The app opens
full-screen with its own icon. Notifications (iOS 16.4+) only work from the
installed app, and only after tapping **Enable** inside it — iOS requires the
permission prompt to come from a user gesture.

### Push notifications are best-effort

GitHub Pages is static — there is no server to originate pushes. What you get:

- **In-app banners**: always, every time the app opens while a warning is
  active. This is the reliable channel.
- **Local OS notifications**: fired by the app/service worker the moment a
  warning condition turns newly active.
- **FCM**: the device registers a token (stored on your user doc under
  `fcmTokens`) so a future Cloud Function — or a test message from the
  Firebase console — can reach the device. Nothing depends on this working.

## Data model (Firestore)

```
users/{uid}                      ← settings live on the user doc
  currency, categories[], weekStartsOn, excludedFromDiscretionary[],
  actualBalance, actualBalanceUpdatedAt, fcmTokens[]

users/{uid}/transactions/{id}
  date, amount, type (income|expense), category, needOrWant (need|want|null),
  paymentMethod (cash|debit|credit), cardId?, cycleId?, paysCardId?, note

users/{uid}/cards/{id}
  name, expectedClosingDay (1-31), apr?, creditLimit?, startingBalance

users/{uid}/cards/{id}/cycles/{YYYY-MM}
  expectedCloseDate, actualCloseDate?, confirmed, statementTotal?

users/{uid}/fixedExpenses/{id}   name, amount, dueDay, category
users/{uid}/incomeSources/{id}   name, expectedAmount, frequency
```

## Conventions the math relies on

- **Card payments are transfers.** An expense with `paysCardId` set moves
  money from the bank to a card. It reduces that card's balance and is never
  counted as spending or income — the original credit purchases already were.
- **Card balance** = `startingBalance` + charges − refunds − payments.
  Credit exposure (dashboard) is the sum across cards; net position is
  bank balance − exposure.
- **Income on credit is a refund** to the card, not real income.
- **Discretionary spend** = every expense except transfers and the categories
  in `excludedFromDiscretionary` (default: Bills & Utilities, Subscriptions,
  Debt Payment — those are represented by fixed expenses instead).
- **Safe-to-spend** (F5): budget = max(expected monthly income, actual income
  this month) − fixed expenses; today's number = (budget − discretionary
  spend so far) ÷ days remaining including today. Weekly line =
  budget ÷ days-in-month × 7.
- **Statement cycles** (F6): a cycle is named for the month it closes in;
  window is (previous close, close], end-of-day inclusive. Transactions
  within ±2 days of an unconfirmed boundary are flagged amber instead of
  being trusted. Reconciling a statement (F7) records the actual close date,
  re-buckets affected transactions, and updates the card's expected closing
  day going forward.
- **Streaks** (F13) compare each completed week's discretionary spend to that
  month's weekly line, using today's income sources / fixed expenses for past
  months (historical settings aren't versioned).

## Known limits (v1)

- Bank balance is manual — no bank sync.
- Analytics is not initialized (the `measurementId` sits unused).
- True server-originated push needs a Cloud Function later (Blaze plan);
  see "Push notifications are best-effort" above.
