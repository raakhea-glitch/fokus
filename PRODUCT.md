# Fokus

## What it is

A single-user, offline-first personal app for one person with ADHD: a habit stamp
card and a money ledger in one installable PWA. No account, no sync, no server.

## Who

One adult with ADHD in Indonesia. Uses a phone, one hand, often at night in bed
or in a hurry between tasks. Short attention, low working memory, easily shamed
by red overdue badges and long lists.

## Jobs

1. Show today only, and make the next action obvious in under three seconds.
2. Let a habit be marked done in one tap; forgive missed days without erasing progress.
3. Answer "how much can I safely spend today?" with one number, then log an
   expense in two taps.
4. Never require setup decisions the user cannot make right now.

## Product truth

- Habits are daily; each has a name, an icon, an optional timer length (2 minutes
  by default for timed habits, inferred from a title like "Rapikan kamar 5
  menit"; non-time habits such as "Minum air" have no timer), and a log of
  completed dates. Habits are edited behind a pencil, and deleting always asks
  first.
  Marking done gives a short haptic and a stamp animation (skipped when the
  system asks for reduced motion). A missed yesterday is answered with
  "Kemarin terlewat, hari ini mulai lagi" and a "Balik lagi" note on return -
  never a red badge. The focus card shows one habit at a time but can be swiped
  (or stepped with arrows/dots) to start with a different pending habit; that
  choice lasts for the day, so a timed second habit is usable without checking
  the first one.
- Money is a single balance, monthly income, a monthly savings commitment, a list
  of bills with due days, and an expense log. Every number, bill, and transaction
  can be edited or deleted by the user.
- Expenses keep a two-tap flow: four quick category chips (most used, then
  default order) open the form with that category already picked, and the last
  used category is remembered. The amount field stays focused first.
- An in-app report answers "where did it go?" with this month's total, a 14-day
  bar view, category share, in/out flow, and savings progress. It is a mirror,
  not a scorecard. A short, positive 7-day summary sits on top: one sentence
  plus stamps, active days, and money set aside.
- A compact `?view=widget` screen shows only "Satu hal dulu" and "Uang aman hari
  ini" with no tabs, reachable from Atur and a manifest shortcut. It is a web
  widget view, not an Android home-screen widget - PWAs cannot register native OS
  widgets - so the app says this plainly instead of pretending.
- "Safe to spend today" = (balance − unpaid bills this month − savings still owed
  this month) ÷ days left in month. Tapping the number opens the full breakdown;
  monthly income is shown for context only, never added again (it is already in
  the balance when logged).
- Theme choices are explicit: auto follows the phone, light always light, dark
  always dark, and the settings description says which one is active.
- Data lives in localStorage on the device. Export/import JSON is the only backup.
  "Mulai dari nol" needs two confirmations.
- Works offline after first load; installable from Chrome on Android.

## Constraints

- Bahasa Indonesia, informal "kamu".
- No accounts, no cloud, no telemetry, no external runtime requests (fonts self-hosted).
- Mobile-first 9:16; must also read well at 430–1440 px wide.
- One-handed reach: primary actions at the bottom.
- Respect reduced motion; AA contrast; 44 px minimum targets.

## Success

The user opens the app, sees one thing to do and one number to spend, does both,
and closes it in under a minute — and comes back tomorrow without dread.
