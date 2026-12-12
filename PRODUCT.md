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

- Habits are daily; each has a name, an icon, a timer length (default 2 minutes,
  inferred from a title like "Rapikan kamar 5 menit"), and a log of completed
  dates. Habits are edited behind a pencil, and deleting always asks first.
- Money is a single balance, monthly income, a monthly savings commitment, a list
  of bills with due days, and an expense log. Every number, bill, and transaction
  can be edited or deleted by the user.
- An in-app report answers "where did it go?" with this month's total, a 14-day
  bar view, category share, in/out flow, and savings progress. It is a mirror,
  not a scorecard.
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
