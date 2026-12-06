# Shipper Desk

A table-based request desk that replaces the Key Accounts WhatsApp group: every shipper problem is a
request on a waybill, with an explicit "whose turn is it" status, a reply SLA, reminders, internal
notes, cover/delegation, notifications and monthly reports. Arabic (RTL, default) and English.

Built to run entirely on the **Firebase Spark (free) plan**.

## How it feels to use

- **Inbox, like a WhatsApp group per shipper** (`/requests`). Staff get a chat list of shipper
  "groups" on the side, sorted by who is waiting on us (red = overdue, burgundy = needs action).
  Shippers land straight in their own group. Requests appear as message bubbles, oldest to newest,
  with day separators, and new ones arrive live at the bottom.
- **Tags.** Every request carries a coloured tag (the problem type). Tag tabs with live counts
  filter the conversation, and status chips ("Needs my action", "Waiting on…", "Overdue",
  "Resolved") sit under them. Tag colours come from a colour-blind-validated palette and are fixed
  per tag (Settings → Problem types → Tag colour), always shown with the tag name.
- **One thread per request.** Tapping a bubble opens its own conversation: the request, every K account
  reply, status changes, quick actions (resolve, close, reopen, reminder; confirm/reopen for the
  shipper) and a reply box. Internal notes stay staff-only. The bubble shows the latest reply and
  the reply count, so the group stays readable.
- **Sending a request is like sending a message:** pick a tag, type the waybill and what happened,
  attach photos, send. The duplicate check and "add as follow-up" still apply. A Table view is one
  click away for staff.
- **Dashboard per shipper** (`/dashboard`; staff choose a shipper or all; admins also reach it
  from Settings → Shippers → Dashboard; shippers see their own). It shows KPIs, requests by tag,
  current status, requests per day stacked by tag (hover for exact numbers, or switch to a table),
  a tag summary with "open now", the latest requests, CSV export and print.

## Architecture

```
Browser (Next.js client)                      Next.js server (Vercel)                 Firebase (Spark)
─────────────────────────                     ───────────────────────                 ────────────────
Firebase Auth (email/password) ──ID token──►  Route handlers  src/app/api/*           Auth (custom claims: role, shipperId)
Firestore realtime READS  ◄───────────────────── (rules: read-only, by claim) ───────  Firestore
  - visible table page only (25 rows)         verify token → role → Zod → service
  - open drawer: ticket + events (+ notes)    src/server/services/* (firebase-admin)  ──► writes (tx/batch) + stats/*
  - bell: latest 20 notifications             channels: in-app · FCM · email · WA*    FCM web push (free)
count() for tab counters (every 2 min)        /api/cron/sla-check  ◄── cron-job.org / GitHub Actions + open staff tabs
Cloudinary signed upload ◄── /api/uploads/sign                                         Cloudinary (free tier) for images
```

- **All writes go through route handlers.** `firestore.rules` denies every client write; handlers verify
  the Firebase ID token, check the `role` claim, validate with Zod, rate-limit per user, then write with
  firebase-admin. Business logic lives in thin services under `src/server/services` so it can move to
  Cloud Functions later without touching the UI.
- **Pure, tested business logic** in `src/lib`: SLA/business-hours maths (`sla.ts`), status transitions
  (`transitions.ts`), effective assignee/delegation (`effective-assignee.ts`), bulk parsing
  (`bulk-parse.ts`), duplicate detection (`duplicates.ts`), stats increments and report aggregation
  (`stats.ts`), query planning (`ticket-query.ts`). `npm test` runs 31 unit tests.

### Spark-plan decisions

| Need | Blaze answer | What this MVP does instead |
| --- | --- | --- |
| Server logic | Cloud Functions | Next.js route handlers + firebase-admin |
| Scheduled SLA checks | Cloud Scheduler | `/api/cron/sla-check` (Bearer `CRON_SECRET`) called by cron-job.org or GitHub Actions, plus a 30 s watcher in open staff tabs. Idempotent via `breachNotified` / `warnNotified` / `reminderNotified` flags flipped in transactions |
| Images | Cloud Storage | Cloudinary signed uploads behind `ImageStorage` (`src/lib/image-storage`) |
| Email | Trigger Email extension | `NotificationChannel` adapter: Resend (HTTP) or SMTP (nodemailer) |
| Push | — (FCM is free) | FCM web push + PWA (`public/firebase-messaging-sw.js`, manifest, install prompt) |
| Reports | BigQuery / triggers | `stats/{yyyy-mm-dd}_{shipperId}` counters incremented in the same transaction/batch as each mutation |
| Sign-up | — | None. Admins create users via `/api/admin/users`; roles are custom claims |

### File tree

```
src/
  app/
    [locale]/layout.tsx              html lang/dir, font, providers
    [locale]/(auth)/login            email/password only (role comes from verified custom claims)
    [locale]/(app)/requests          tabs, filters, table/cards, drawer (?ticket=)
    [locale]/(app)/requests/new      single form (duplicate check) + bulk paste
    [locale]/(app)/reports           KPIs, charts, per shipper / K account, CSV, print
    [locale]/(app)/settings          general, problem types, shippers, users (admin)
    [locale]/(app)/cover             delegations (staff)
    [locale]/(app)/preferences       notification channels, language, phone
    api/tickets, tickets/bulk, tickets/duplicates, tickets/[id]/{reply,status,reminder}
    api/delegations, delegations/[id], uploads/sign, notifications/read, me/{devices,prefs}
    api/admin/{users,settings,problem-types,shippers}, api/cron/sla-check
  server/   firebaseAdmin, auth, http, rateLimit, convert
            services/{tickets,sla,notifications,stats,delegations,admin,reference}
            channels/{inApp,push,email,whatsapp(stub)}   storage/cloudinary
  lib/      sla, transitions, bulk-parse, duplicates, permissions, effective-assignee, stats,
            ticket-query, problem-fields, schemas (Zod), notification-text, time, firebase, api,
            image-storage/{types,compress,cloudinary,index}
  components/ ui, table, cards, drawer, filters, forms, sla, shell, providers
  hooks/    useTickets (page + counts), useTicketDetail, useNotifications, usePush, useSlaWatcher, …
  messages/ ar.json, en.json  (keys are type-checked)
  styles/   tokens.css (light + dark-ready), globals.css
  proxy.ts  locale routing (/ → /ar/requests)
public/     manifest.webmanifest, firebase-messaging-sw.js, icons/
scripts/    seed.ts, build-indexes.mjs, make-icons.mjs, next-emulator.mjs
firestore.rules, firestore.indexes.json, firebase.json, .env.example, .env.emulator
.github/workflows/sla-cron.yml
```

## Try it locally with the emulators (no Firebase project needed)

Requires Node 20+, the Firebase CLI and **Java 21+** for the Firestore emulator.

```bash
npm install
npm run emulators          # terminal 1: auth + firestore emulators (UI on http://127.0.0.1:4005)
npm run seed:emulator      # terminal 2: demo users, 4 shippers, ~90 requests, stats, a delegation
npm run dev:emulator       # http://localhost:3300 → sign in with a seeded account (password = SEED_PASSWORD)
```

Image upload, push and email need real credentials; everything else works offline.

## Setup with a real Firebase project

1. Create a Firebase project (Spark). Enable **Authentication → Email/Password** and **Firestore**.
2. Add a Web app; copy its config into `.env.local` (start from `.env.example`).
3. Project settings → Service accounts → *Generate new private key*; put `project_id`, `client_email`,
   `private_key` into `FIREBASE_ADMIN_*` (keep the key quoted; `\n` is converted at runtime).
4. Project settings → Cloud Messaging → Web Push certificates → generate a key pair → `NEXT_PUBLIC_VAPID_KEY`.
5. Cloudinary (free): copy cloud name / API key / secret into `CLOUDINARY_*`. Uploads are signed per image
   (max 3), restricted to jpg/png/webp and to `CLOUDINARY_FOLDER/tickets/{id}` or `/drafts/{uid}`.
6. Email: set `RESEND_API_KEY` (and a verified `EMAIL_FROM`) **or** `SMTP_*`.
7. Deploy rules and indexes:
   ```bash
   npm i -g firebase-tools && firebase login
   firebase use <project-id>
   npm run deploy:rules       # firestore:rules + firestore:indexes (indexes take a few minutes to build)
   ```
   `firestore.indexes.json` is generated by `npm run indexes` (30 composite indexes covering every
   table filter combination, the overdue tab, waybill search, duplicate check, cron queries, the
   timeline, notifications, stats and delegations).
8. Seed: `npm run seed` (add `-- --reset` to wipe tickets/stats/notifications/delegations first).
   Demo accounts use `SEED_PASSWORD`.
9. `npm run dev`, or deploy to Vercel: import the repo, add every variable from `.env.local`
   (and set `APP_URL` to the Vercel URL).

### External cron (pick one)

- **cron-job.org**: create a job → URL `https://<app>/api/cron/sla-check`, method POST, every 1–5 min,
  header `Authorization: Bearer <CRON_SECRET>`.
- **GitHub Actions**: `.github/workflows/sla-cron.yml` runs every 5 minutes; add repository secrets
  `APP_URL` and `CRON_SECRET`.

Each run: flags reply-SLA breaches (event + stats + notify assignee and supervisors), sends 70% warnings,
fires due reminders, auto-closes requests resolved more than `autoCloseDays` ago. Running it twice is safe.

## Quota notes (Spark: ~50K reads, 20K writes, 20K deletes per day, 1 GiB)

- Table: one realtime listener on the **visible page only** (`limit(pageSize + 1)`), cursor pagination.
  When "my shippers" exceeds Firestore's 30-value `in` limit, one query per chunk is merged client-side.
- Overdue tab listens on `status in [new, waiting_us] order by replyDueAt` and filters by time on the
  client, so the listener does not restart every minute.
- Tab counters use `count()` (1 read per 1,000 matches), refreshed every 2 minutes while the tab is
  visible and after the user's own mutations, never via listeners.
- Drawer listeners (ticket, ≤200 events, ≤100 notes) exist only while it is open. Bell: latest 20 only.
- Reference data (settings, problem types, shippers, staff names, delegations) is read once per
  session and refreshed every 5 minutes; the server caches the same data for 60 s.
- Reports read `stats/{day}_{shipper}`: a 30-day report for 4 shippers is ≤120 reads.
- The client SLA watcher only calls the cron endpoint when a ticket on screen is actually due, and the
  server throttles staff-triggered runs to one per 20 s per instance.
- Firestore's persistent local cache is enabled so reloads reuse cached documents.
- Rough budget: 5 staff + 40 shippers using the app all day stays well under 50K reads.

## Assumptions (please confirm)

- **Location**: the project lives in its own folder (`D:\IHOPE\web\shipper-desk`), separate from other apps.
- **Versions**: Firebase JS SDK 13 and firebase-admin 14 (the spec says v10; the modular API is the same).
  Next.js 16 (`proxy.ts` replaces `middleware.ts`). TanStack Table pinned to v8.
- **i18n**: a small typed dictionary loader instead of next-intl (fewer moving parts; keys are checked
  at compile time).
- **Sorting**: the Date column sorts on the server (Firestore order); other columns sort within the
  current page (shown in the header tooltip). Full server-side sorting on every column would need many
  more composite indexes.
- **Waybill search** is a prefix search and ignores the other filters (Firestore range-filter limits).
- **Tags = problem types** (one tag per request, configurable with a colour). Free-form multiple
  tags per request are not in this version.
- **Overdue** means the *reply* SLA is overdue. Resolution SLA is shown in the drawer, not as a tab.
- **"My shippers"** is computed from the shippers list already loaded for the filter dropdown plus active
  delegations to me (no extra reads). It is on by default for K accounts, off for supervisors.
- **Stats** are attributed to the ticket's creation day; `byStatus` holds the current status of tickets
  created that day (moved on every transition). Resolution time counts each resolve (including after a
  reopen).
- **Staff follow-up via "Add as follow-up"** is recorded as a shipper-side message (it restarts the reply clock).
- **Shippers can** confirm (close) or reopen a resolved request, and reply on anything not closed.
- **WhatsApp** is a stub that logs the Cloud API template payload (`shipper_desk_<type>` templates).
- No screenshot was attached to the brief, so the design follows the written direction (cream background,
  white rounded cards, burgundy accent, pill badges).

## Upgrading to Blaze later

- Move `src/server/services/*` into Cloud Functions: `onCall`/HTTPS for mutations, Firestore triggers
  for notifications and stats (`onDocumentWritten` on tickets), `onSchedule` instead of the external cron.
- Replace `cloudinaryStorage` with a Firebase Storage adapter in `src/lib/image-storage/index.ts` and
  add Storage rules mirroring the ticket read rules.
- Swap the email channel for the Trigger Email extension (write to a `mail` collection).
- The client keeps reading Firestore the same way; only `src/lib/api.ts` call sites would change if you
  switch from route handlers to callable functions.
