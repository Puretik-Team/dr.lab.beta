# Expired subscription window and work lock: app plan

Companion plan: `dr.lab-apiV2/plan.md` (the API). **The API must be deployed before this app is released.**

Status: Tasks 1 to 7 and 9 are built on branch `subscription-guard`, not committed, not released. The checks in Task 8 that need a database or the desktop app have not been run.

## Goal

When a subscription ends, show a window with two choices: update the subscription, or log out. There is no switching to the free plan. The window can be closed, but everything related to work stays blocked until the subscription is updated.

Sync between computers is included in the subscription. When two accounts share a lab, each one must be subscribed.

**Each account updates its own subscription, staff included.** Nobody is told to ask another account to pay.

**Only the server ends a subscription, by the server's time.** The laptop's clock is never used, so changing it does nothing. There is no limit on working offline.

## How it works today

`src/components/ContainerV2/index.jsx` shows a window that cannot be closed, with "Renew online" and "Contact us". It compares the end date with the PC's clock, so changing the date gets around it. It looks only at the lab the account works in, and staff are not told what to do.

## What people will see

Every account sees the same window and pays for itself. The API sends whether the account is blocked and why.

### The subscription ended

```
┌──────────────────────────────────────────────┐
│                                            ✕ │
│                     ⚠                        │
│         Your subscription has ended          │
│   Update your subscription to continue       │
│   working and syncing.                       │
│                                              │
│   [         Update subscription          ]   │
│   [               Log out                ]   │
│                 Contact us                   │
└──────────────────────────────────────────────┘
```

**Update subscription** opens the existing payment window on top. It always pays for the account's own subscription.

### The account never had one

For example new staff in a subscribed lab. The buttons are the same.

```
┌──────────────────────────────────────────────┐
│                                            ✕ │
│                     ⚠                        │
│           You need a subscription            │
│   Each account needs its own subscription    │
│   to work in this lab.                       │
│                                              │
│   [         Update subscription          ]   │
│   [               Log out                ]   │
│                 Contact us                   │
└──────────────────────────────────────────────┘
```

### Another account's subscription ended

No window: this account keeps working. If it is the shared lab's own subscription, sync waits until it is renewed.

### Logging out

Logging out uses the existing sign-out. It deletes nothing: the lab's data, including changes not synced yet, stays on that PC and syncs after the subscription is updated and someone logs in again.

"Leave this lab" is not in the window. It stays in Settings, with its existing warning that it deletes the local data.

### After closing the window

- **Settings** still opens: account info, language, updating the subscription, leaving and signing out.
- Every other page shows the title of the window and a **See options** button that reopens the window. The page itself is not loaded.
- Database export and import in Settings are disabled.

### Free labs

Labs already on the free plan see no window and work as they do today, without sync.

## When it appears

1. At startup or login, if the account is blocked.
2. While the app is open and online, within about a minute of the subscription ending on the server.
3. When the API refuses a request with 402 `SUBSCRIPTION_EXPIRED`, including sync requests.

It goes away by itself, within a minute, when the subscription is updated from another computer.

**Offline:** the app keeps the server's last answer. An account that was blocked stays blocked. One that was active keeps its local work (patients, visits, results and printing) until it connects, even if the subscription ended meanwhile. WhatsApp and sync always need the server.

While the window is open, the page behind it stays loaded. If the subscription ends while someone is typing results and it is updated without closing the window, that work is still there. Closing the window discards it.

## Files

| File | Change |
|---|---|
| `src/helper/subscription.js` | New. Works out whether work is locked |
| `src/helper/subscription.test.mjs` | New. Tests |
| `src/components/SubscriptionGate/store.js` | New. Whether work is locked and the window is open |
| `src/components/SubscriptionGate/index.jsx` | New. The window, the timer and the refresh |
| `src/components/SubscriptionGate/LockedScreen.jsx` | New. What replaces work pages |
| `src/hooks/usePlan.jsx` | Keep the server's answer; add `refreshPlan` |
| `src/libs/api.js` | Report 402 refusals |
| `src/control/renderer.js` | Report 402 refusals of sync requests |
| `src/components/ContainerV2/index.jsx` | Replace the old window; show the locked page |
| `src/screens/SettingScreen/index.jsx` | Disable export and import; keep the plan on save |
| `src/dictionaries/eng.json`, `ar.json`, `ku.json` | New texts |
| `docs/MULTI_PC_SYNC.md` | Sync is part of the subscription, no longer turned on by hand |

No new dependencies, no database change, and no change to the sync engine.

## Task 1: Follow the server's answer

`subscription` is the field the API sends: `{ access, reason, expiredAt, endsAt, serverTime }`. **Produces**, in `src/helper/subscription.js`, with no use of the PC's clock:

| Function | Result |
|---|---|
| `isWorkLocked(subscription)` | `true` only when `access` is `blocked` |
| `nextCheckDelay(subscription)` | How long to wait before asking the server again: the time left (`endsAt` minus `serverTime`), at least a minute and at most an hour |
| `lockTitle(subscription)` | Which title fits: ended, or never subscribed |
| `daysLeft(subscription)` | Whole days left for the "expires soon" banner, or `null` |
| `keepLastAnswer(userData, saved)` | Keeps the same account's last answer when the server leaves `subscription` out |

- [x] Tests in `src/helper/subscription.test.mjs`, including the PC clock moved 400 days back and ahead. Run with `node --test src/helper/subscription.test.mjs`.

Limit: someone who goes offline before the subscription ends, and never connects again, keeps the local work. This is the accepted cost of having no offline limit.

## Task 2: Keep the server's answer

In `src/hooks/usePlan.jsx`. **Consumes** `subscription` from `POST /app/user`.

- [x] In `getUserData`, pass the answer through `keepLastAnswer`. It is saved with `lab-user`, so a lock also holds offline.
- [x] Add `subscription` (default `null`) to the store, and fill it in `updateData`.
- [ ] Add `refreshPlan()`: fetch the user, save `lab-user`, update the store. It must not touch sync or the header image, because it runs every minute while locked. If the request fails, it changes nothing.
- [ ] Keep passing `syncEnabled` to `setSyncConfig` unchanged while locked. Turning sync off would stop the app tracking deletes, so the two sides could disagree after renewing.

The app needs no new sync setting: the API turns `syncEnabled` on with the subscription, and the app already follows it.

In `src/screens/SettingScreen/index.jsx`:

- [ ] Saving lab info replaces `lab-user` with a response that has no plan, which would remove the lock at the next offline start. Merge it into the saved value instead.

## Task 3: React when the API refuses

**Produces** the store `useSubscriptionGate`:

| Member | Purpose |
|---|---|
| `locked` | Work is blocked |
| `dismissed` | The window was closed |
| `refusals` | Counts 402 refusals, so the gate knows to refresh |
| `setLocked(locked)` | On a real change, also reopens the window |
| `show()` / `close()` | Open or close the window |
| `refused()` | Adds one to `refusals` |

- [ ] In `apiCall`, on status 402, read `res.clone()` and call `refused()` when the code is `SUBSCRIPTION_EXPIRED`. Use the clone so callers can still read the response.
- [ ] In the `sync-fetch-request` listener in `renderer.js`, do the same with the body it already reads. Still send the reply to the sync engine.
- [ ] `PLAN_REQUIRED` does not open the window: the account can still work, only without sync.

The sync engine needs no change. It treats 402 as a normal failure, waits longer between tries and keeps unsynced changes queued.

## Task 4: The window

`src/components/SubscriptionGate/index.jsx`, mounted once in `ContainerV2`, before `RenewPlanModal`.

- [x] **Lock:** when `subscription` changes, pass `isWorkLocked` to `setLocked`. Open the window on mount if already locked.
- [x] **Ask again:** call `refreshPlan()` after `nextCheckDelay`, and when the computer comes back online. After a failed check, try again every 5 minutes.
- [ ] **Refresh:** call `refreshPlan()` when `refusals` changes and every 60 seconds while locked. Clear the timers on unmount.
- [ ] **Unlock:** when `locked` goes from true to false, call `initUser()`, then `fireAndForget({ query: "syncNow" })`.
- [ ] **Layering:** use `zIndex={1050}`, above page windows (1000) and below the payment window (1100). Clicking outside does not close it; ✕ and Escape do, except while logging out.
- [x] **Text:** choose the title and message from `subscription.reason`:

| `reason` | Title | Message |
|---|---|---|
| `EXPIRED` | `SG_Title` | `SG_PayMsg` |
| `NONE` | `SG_NeedTitle` | `SG_NeedMsg` |

  If `canRenew` is false, use `SG_ContactMsg`. This is only for staff the API script has not reached yet.

- [ ] **Update subscription:** shown only when `canRenew` is true. Opens `useRenewPlan.getState().show()`.
- [ ] **Log out:** always shown. Uses the existing `signout()` helper with the button loading and disabled. It works offline.
- [ ] **Contact us:** keep the existing `PopOverContent`.

## Task 5: Block the work pages

In `src/components/ContainerV2/index.jsx`:

- [ ] Remove `isSubscriptionWarning` and the old window. The "expires soon" banner keeps its 3-day rule, uses `daysLeft` so it follows the server's time and also covers an account's own subscription, and is hidden when `locked`.
- [ ] When `locked && dismissed` and the path is not `/settings`, render `LockedScreen` instead of `children`.
- [ ] While locked, clicking any menu item except Settings opens the window instead of navigating. Sign out, theme and collapse keep working.

In `src/screens/SettingScreen/index.jsx`:

- [ ] Add `locked` to the `disabled` condition of the export and import buttons.

## Task 6: Texts

- [ ] Add these keys to all three dictionaries and remove `SubscriptionAlertTitle` and `SubscriptionAlertMsg` once nothing uses them. Have a Kurdish speaker check `ku.json`.

| Key | English | Arabic |
|---|---|---|
| `SG_Title` | Your subscription has ended | انتهى اشتراكك |
| `SG_PayMsg` | Update your subscription to continue working and syncing. | جدّد اشتراكك لمتابعة العمل والمزامنة. |
| `SG_NeedTitle` | You need a subscription | تحتاج إلى اشتراك |
| `SG_NeedMsg` | Each account needs its own subscription to work in this lab. | يحتاج كل حساب إلى اشتراك خاص به للعمل في هذا المختبر. |
| `SG_ContactMsg` | Contact us to update it. | تواصل معنا لتجديده. |
| `SG_Update` | Update subscription | تجديد الاشتراك |
| `SG_SeeOptions` | See options | عرض الخيارات |

Reuse `SignOut`, `ContactUs` and `SomethingWentWrong`.

## Task 7: Update the sync document

- [ ] In `docs/MULTI_PC_SYNC.md`, replace "Enabling sync for an account": sync comes with the subscription, each PC logs out and in once, and accounts that share a lab must each be subscribed.

## Task 8: Check it in the app

Run the app against a local copy of the new API with made-up labs, using a separate app data folder so the real `drlab.db` is never touched. **Never test leaving a lab with real data: it deletes the local database.**

- [ ] Owner, expired: the window opens at startup with Update subscription and Log out, and nothing about a free plan. Close it: work pages are blocked, Settings opens, and the menu reopens the window.
- [ ] Owner opens payment: it appears above the window. Closing it returns to the window.
- [ ] Two accounts in one lab, both subscribed: a patient added on one appears on the other.
- [ ] The moved account's own subscription ends: it gets the window, and payment shows its own lab. The other account keeps working and sees no window.
- [ ] New staff in a subscribed lab: "You need a subscription". They pay, and the window closes.
- [ ] The shared lab's own subscription ends: staff who are subscribed keep working and see no window.
- [ ] Make changes, let the subscription end, log out, renew on the server, log in: the changes are still there and sync.
- [ ] Renew on the server while the window is open: it closes within a minute and sync starts again.
- [ ] Set an end date two minutes away: the window appears without a restart.
- [ ] Move the PC clock 400 days back, then ahead: nothing locks or unlocks.
- [ ] Go offline while active and pass the end date: work continues. Reconnect: the window appears.
- [ ] Start offline with an expired account saved: still locked, and Log out works.
- [ ] Active, free and full-version labs: no window.
- [ ] Arabic, Kurdish and English, in light and dark themes: the layout and text direction are right.
- [ ] Run `npx parcel build index.html --dist-dir <temporary folder>` and confirm it builds.

## Task 9: Forced update

The API names the oldest version still allowed. An older app shows "Update required", which covers everything, login included, and has no Later button.

| File | Change |
|---|---|
| `src/control/forcedUpdate.js` and its test | New. Decides when to lock |
| `src/components/UpdateRequired/index.jsx` | New. The window |
| `index.js` | Asks the API, then uses the existing updater |
| `src/App.js`, dictionaries | Show the window; new `FU_` texts |

- [x] Ask the API at startup and every 15 minutes. The download starts by itself; the person then presses **Restart and update**.
- [x] Lock only when an update is really there to install. A minimum set too high by mistake locks nobody.
- [x] Once locked, stay locked offline and after a restart. An app that was not locked never locks because of missing internet.
- [x] If the lock appears while the app is in use, offer **Finish my work first (15 minutes)**, once.
- [x] Optional updates keep their Download / Later question.

Limits:

- **Versions installed before this one cannot be forced.** They do not have this check.
- **Windows only.** There is no update feed for macOS.

To check on a Windows PC, with a test feed and a test API:

- [ ] Install an older build that has this check and set the minimum above it: it locks, downloads, restarts into the new version, and the lab's data is still there.
- [ ] Cut the internet during the download: "Try again" appears and works.

**Before the next release:** older apps cannot download 1.2.5. Its `latest.yml` names `Dr.Lab Setup 1.2.5.exe`, but the uploaded file is `Dr.Lab-Setup-1.2.5.exe`, so the download answers 404. The current `scripts/uploadRelease.js` writes the right name. Upload the next release with it.

## Not included

- Any way to go from an ended subscription to the free plan.
- Enforcing the print limit for free labs. The app shows it but never applies it: `canPrint()` in `src/hooks/usePlan.jsx` is never called.

## Assumptions to confirm

The API plan lists two: the full version includes sync but covers only the account that bought it, and an account without its own subscription is blocked from all work in a subscribed lab.
