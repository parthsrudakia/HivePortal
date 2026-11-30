<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# UI must match hiveny.com

All UI work in this portal must visually align with the public Hive marketing site at https://hiveny.com. The portal is internal, but it shares brand. Use these tokens (defined in `src/app/globals.css` via Tailwind v4's `@theme`):

**Colors (exact, from hiveny.com source):**
- `--color-ink: #1a1a18` — primary text, dark surfaces
- `--color-accent: #d4920b` — honey gold, primary accent / CTAs
- `--color-accent-dark: #b87d09` — accent hover state
- `--color-accent-text: #9a6f08` — accent text on light backgrounds (links)
- `--color-cream: #f5f2ed` — warm off-white background
- `--color-warm: #e8e3db` — warm beige (subtle panels)
- `--color-stone: #c4bdb3` — borders / dividers
- `--color-muted: #8a8378` — muted text
- `--color-white: #fefdfb` — warm white

**Fonts (Google Fonts, loaded in `app/layout.tsx`):**
- Sans (body/UI): **DM Sans** — weights 300, 400, 500, 600
- Serif (display/italic accent): **Cormorant Garamond** — italic 300/400 for emphasis words

**Type usage:**
- Body and form text: DM Sans 400.
- Headings: DM Sans 500–600.
- Italicized accent words within headings (e.g. *"Redefined"*, *"Vacancy"*): Cormorant Garamond italic.

**Spatial rhythm:**
- Generous vertical spacing between sections (py-16 / py-20 desktop).
- Max-content width ~1200px (`max-w-6xl`).
- Cards: warm white background, soft shadow, no hard borders; rounded-xl.
- Buttons: rounded-full or rounded-lg, solid honey for primary, ink outline for secondary.

When designing a new screen, prefer the cream background with white card surfaces and honey accents over generic Tailwind grays.

# Architecture

Internal operations portal for Hive co-living: tenants & rent, properties/rooms, inventory & listings, cleaning, bank reconciliation, lease agreements, and stored credentials.

## Stack

- **Next.js 16** (App Router) + **React 19**, **TypeScript**.
- **Tailwind v4** — tokens via `@theme` in `src/app/globals.css` (see brand guide above). No `tailwind.config.js`.
- **Supabase** — Postgres + Auth + RLS. `@supabase/ssr` for cookie-based sessions.
- **Anthropic SDK** (`@anthropic-ai/sdk`) — drives the Telegram ops bot.
- **Resend** + **Gmail API** + **Microsoft Graph** — transactional email and agreement drafts.
- **exceljs** / **papaparse** — spreadsheet export and reconciliation CSV parsing.
- **zod** for input validation, **sonner** for toasts.

## Layout

- `src/app/(app)/**` — the authenticated portal. One folder per feature (`tenants`, `properties`, `inventory`, `cleaning`, `utilities`, `reconciliation`, `agreements`, `credentials`, `projects`, `reports`, `settings`). Each typically has `page.tsx` (Server Component for reads) + `actions.ts` (`"use server"` mutations) + colocated client components.
- `src/app/login`, `src/app/auth/**` — login, invite acceptance, password reset.
- `src/app/api/**` — `telegram/route.ts` (bot webhook), `cron/{rent-reminders,notification-followups}/route.ts` (Vercel cron, guarded by `CRON_SECRET`), `inventory/**` (read-only inventory API for internal scripts, bearer-token guarded by `INVENTORY_API_KEY`; core listing data plus each room's `listing_action` — no tenants/ads), `utilities/statements/route.ts` (statement intake for the external statements agent: the agent POSTs the PDF plus the fields it read; the portal verifies them against the PDF text with `src/lib/utility-verify.ts` — no model call — and only falls back to Claude extraction when a check fails; guarded by `UTILITIES_API_KEY`; shares the save path `ingestBill` in `src/lib/utility-ingest.ts` with portal uploads; `utilities/coverage/route.ts` (same key) tells the agent the last billing period logged per unit/account so it only downloads newer statements; `?source=pseg|coned` filters by `utility_bills.source`, which the agent sets on every submission; `utilities/bills/route.ts` (same key) returns past bills with line items, filterable by `?source=`/`?property_id=`/`?utility_type=`/`?account=`/`?from=`/`?to=` (period end)), and `tenants/route.ts` (read-only tenant contact API for the text-responder bot — name/email/phone/unit/room with `?phone=`/`?q=` lookup; guarded by its own `TENANTS_API_KEY` since it returns PII), and `credentials/route.ts` (read-only stored logins **with decrypted passwords**, `?property_id=`/`?category=`/`?q=` filters; guarded by its own `CREDENTIALS_API_KEY`; every credential returned is logged to `credential_access_log` with action `api`, and the request fails if that log write fails), and `applications/**` (website application invites, guarded by `APPLICATIONS_API_KEY`: `invites/[token]` GET tells hiveny.com's /apply-now whether an invite is usable, returning only the room label, neighborhood and rent; `complete` POST takes the paid applicant's name, contact and dates and sends the agreement through `sendAgreementRequest` with the invite's room, rent and deposit, to the invite email, idempotently; logic in `src/lib/application-invites.ts`, invites are created on /agreements, New York units excluded), and `projects/**` (Projects board API, read+write, guarded by `PROJECTS_API_KEY`; acts as the board admin — list/get/create tasks, PATCH status/needs_attention/deadline, comment, approve/reject/nudge, delete, plus `members`; tasks addressable by uuid or `seq`; all rules and emails come from `src/lib/board-ops.ts`, the same module the `/projects` server actions wrap), and `sales-kpis/route.ts` (lead-handling KPIs from the sales agents — Grok etc.; one account per POST, told apart by `account_name` (case-insensitive `account_key`); first call dumps all daily history, later calls send new days, a re-sent day replaces the stored one (`sales_kpi_days`); optional `open` lists (waiting on us / never answered) replace that stream's row in `sales_kpi_streams`; each `leads_by_address` entry may carry `unit`/`unit_style`/`handoffs` (per-unit and qualified leads), and optional `listings` (each ad's last-listed/deactivated dates and dated price changes, stored on the stream row) drive days on market and the leads-per-week-before-vs-after-a-price-change trend (`priceChangeTrends`); ads hide the building/unit numbers, so the street address on the ad is the record: the page groups every address line by street name (`inventoryResolver`, no unit kept; `ad_ref` is stored but unused) and notes our building beside it when exactly one sits on that street (`streetBuildings`, never guesses); `rejected` (per day and per address line) counts leads the team labelled "Rejected" after vetting; measurement starts at `KPI_START_DAY` and the POST refuses earlier days; KPI definitions live in `KPI_DICTIONARY` and render on the KPIs page; GET lists accounts with their last stored day; guarded by `SALES_KPIS_API_KEY`; schema, filters and aggregation in `src/lib/sales-kpis.ts`. Shown on the **KPIs** module (`/kpis`, `src/app/(app)/kpis/`; sidebar link, page and its `actions.ts` all gated by the `sales_kpis` permission — it is not a section, so `hasPermission`, not `assertSection`), filterable by account/date range (today, yesterday, 7/30/90 days, this year, all, custom)/platform/agent via `k_*` URL params — account "all" shows every account as its own card, `_overall` ("All accounts — Summary") one composite of them all (`aggregateOverall`); with no `k_*` params the user's saved default (`sales_kpi_prefs`, "Set as default") applies). API docs live on the public `/developers` page (whitelisted in `proxy.ts` like `/docs`; content components in `src/components/docs/`, shared with the public `/docs/inventory-api` page — example payloads must stay fictional since these pages need no login).
- `src/lib/**` — domain logic (see below).
- `src/lib/supabase/{server,client,proxy}.ts` — Supabase clients. `types.ts` is **generated** — never edit by hand.
- `src/proxy.ts` — middleware (`updateSession`) that refreshes the auth cookie on every request.
- `src/instrumentation.ts` — pins the server runtime to `America/New_York`.

## Conventions

- **Reads** in Server Components via `createClient()` from `@/lib/supabase/server` (respects RLS via the user's cookie session). **Privileged/background** work (cron, Telegram, email logging) uses the service-role key with `createClient` from `@supabase/supabase-js` directly.
- **Mutations** are server actions in `actions.ts`, then `revalidatePath()`.
- Mutate rooms through `updateRoomsWithNotification()` (`src/lib/notifications.ts`), not raw `rooms.update()` — it fires room-change notifications and logs events.
- A price (`base_rent`/`bundle_fee`) or `available_from` change on a room that is in inventory before and after the write flags it `listing_action = 'update_price_or_date'` (yellow row) automatically — DB trigger `rooms_flag_price_date_change`, so every write path behaves the same. Only rooms on `no_action` are flagged (Delete/Boost/Priority are kept); it sends no room-change email. The listings bot does not announce a flag being cleared back to `no_action`.
- Transient read failures: the server Supabase client (`src/lib/supabase/server.ts`) uses `retryFetch` (`src/lib/supabase/retry-fetch.ts`), which retries GET/HEAD that failed in transit or came back 502/503/504 — **never a write**. `ledgerRows`/`allLedgerRows` make three attempts on top of that. `LedgerDataError` carries the digest `LEDGER_DATA:<read>`; `src/app/(app)/error.tsx` shows the "data didn't come back complete" copy only for that digest, reloads once on a stale-build error ("Failed to find Server Action" after a deploy), and shows a plain error for anything else.
- Dates: server is ET (see `instrumentation.ts`); for date-only "today" math use `todayISO()` from `@/lib/date`, not `toISOString()`.
- `one()` from `@/lib/relations` normalizes PostgREST joins that come back as object-or-array.
- The generated types cover every table — never use `as any` on a Supabase query. After adding a migration, run `npm run db:types` so new tables/columns are typed.
- Access control: only Vineet (`isMaster()` in `src/lib/access.ts`) has full access; everyone else is configured by him at `/settings/access` (`src/lib/section-access.ts`, table `user_section_access`). **Sections** are a deny-list (`blocked_sections`): each section folder's `layout.tsx` calls `requireSection()`, the nav hides blocked ones, and **every exported server action in a section's `actions.ts` must start with `await assertSection(...)`** (list every section whose UI calls it). **Permissions** are an allow-list (`granted_permissions`: credentials, profitability, ledger, logs, notifications, developers, sales_kpis, assistant) checked with `await hasPermission(...)` — never by email. Postgres mirrors them via `has_portal_permission()` (`is_financial_operator()` = 'ledger'), so new RLS policies for gated data should call `(select public.has_portal_permission('<key>'))`.

## Key domain modules (`src/lib/`)

- `rent.ts` / `rent-data.ts` — carry-forward running rent ledger (single source of truth for balances); anchored at `LEDGER_ANCHOR`.
- `agreements.ts` / `agreement-send.ts` — in-process lease PDF generation (jsPDF) plus the single send path: **every** agreement send (portal UI, Telegram bot, scripts) goes through `sendAgreementRequest`, which refuses any property address that doesn't resolve to an existing `properties` row — agreements can only be sent for units already in the system. The **room is mandatory** on every send (`roomNumber`, optional `roomId`) and must be one of that property's numbered `rooms`; the PDF prints "Room N, <address>" and `agreement_requests` stores `room_id`/`room_number`. After a successful send, `transferOnAgreementSend` (`agreement-transfer.ts`) treats a recipient email that matches exactly one tenant with an active tenancy in another room as a **room transfer** and books it via `transferTenant` (`tenancy-transfer.ts`, shared with the Transfer dialog): old room ends the day before the agreement's move-in, its move-out month bills `tenancies.last_month_rent` (rent ÷ days in month × days stayed — honoured by the ledger, Rent Tracker, reconciliation and collections), new tenancy starts with a prorated first month.
- `application-invites.ts` / `application-deposit.ts`: application links: an invite (`application_invites`, RLS on `has_portal_section('agreements')`) fixes the room, rent and deposit; the website's paid application completes it (atomic claim, so an agreement is never sent twice). After an invited applicant signs, they get one "send half the deposit by Zelle" email from the agreement's mailbox (`deposit_email_sent_at`), retried by the daily cron, which also expires invites after 14 days.
- `google-mail.ts` / `graph-mail.ts` — agreement email drafts: Gmail (personal, NY, no letterhead) vs MS Graph (work account, non-NY, with letterhead).
- `email.ts` / `email-log.ts` — Resend sends + `email_log` audit trail.
- `resend-quota.ts` — Resend free-tier guard. **All Resend mail must go through `sendViaResend()`** (the five `email.ts`/`notifications.ts` senders already do): under the daily/monthly caps it sends now, otherwise it parks the email in `email_queue`. The daily cron drains the backlog (`flushEmailQueue`) FIFO, re-respecting the caps. Caps: `RESEND_DAILY_CAP` (90), `RESEND_MONTHLY_CAP` (3000). Gmail sends use `channel='gmail'` and don't count.
- `charge-notices.ts` — 5-minute correction buffer on the "Other" charge email: `addCharge` parks a `charge_notices` row instead of emailing; deleting the charge cascades it away (no email). Supabase pg_cron pings `/api/cron/charge-notices` every minute when one is due (URL + `CRON_SECRET` in Vault as `portal_url`/`cron_secret`); the daily cron flushes as a safety net. The email is built from the charge at send time.
- `move-out-notice.ts`: the day before a tenant's move-out date the daily cron texts and emails them to clear the fridge/freezer and big trash (`runMoveOutNotices`; a move-out dated today that was never notified is caught up). Non-NY gets the branded Resend card signed Parth, NY a plain Gmail; the text goes from the Zoom number. Sent once per move-out date: `tenancies.move_out_notice_sent_at`, cleared by the trigger `tenancies_rearm_move_out_notice` when `move_out_date` changes. Paused tenancies and room changes inside the same apartment are skipped.
- `notifications.ts` / `lease-reminders.ts` — room-change emails + lease-ending reminders, both run from the daily follow-up cron.
- `portal-tools.ts` — Claude tool handlers shared by the Telegram bot.
- `utility-extract.ts` — Claude (`claude-opus-4-8`, structured output) reads an uploaded utility statement (PDF/photo) into bill data for `/utilities`: matches the unit by service address, extracts only current-cycle charges (previous balance ignored), late fees/other as separate line items. Tables `utility_bills`/`utility_bill_charges`; originals in the private `utilities` bucket.
- `board.ts` / `board-ops.ts` — Projects board (ported from the standalone hiveboard app): task/review workflow, monthly recurring rollover, email notifications, and the daily deadline-reminder pass. Tables `board_tasks`/`board_comments`/`board_prefs`; admin = `isMaster()`, every other portal user is a member. Every board mutation lives in `board-ops.ts` (taking a `BoardActor`) so the UI actions and `/api/projects` share one rule set — add new mutations there, not in `actions.ts`.
- `listings-bot/` — the **listings bot**, a second Telegram bot (own token `LISTINGS_BOT_TOKEN`, webhook `/api/telegram/listings`) that lives in the team's group chat; unrelated to the ops bot and deliberately given no portal-tools (inventory read only, no writes to portal data). `run.ts` posts inventory changes: it diffs the live inventory-API payload (`fetchInventory` reuses the API's query + `serializeRoom`) against `listing_bot_snapshots` (`diff.ts`, no model call) — so a change is caught whichever code path made it — and posts only a short "inventory updated, check the portal" notice (`formatChangeNotice` in `acks.ts`); the room-by-room details are never posted to the group. **Only rooms with an ad up are announced** (`fetchAdPosters` reads `room_ads`; a change to a room with no ad — including a brand-new listing — just updates the snapshot, status `no_ads`), and the post tags only the people who posted those ads: `resolvePosters` maps each ad's `posted_by` (a portal name) to the reminder-list member whose `listing_bot_members.poster_names` carries it (admin sets it with `/link @username Portal Name`; never guessed from Telegram names), and the task's `assignee_ids` is who it waits on (null = whole reminder list: scheduled reminders, older tasks). A poster nobody can be tagged for is named in the post in plain text and not waited on. Triggers on `rooms`/`properties` only stamp `listing_bot_state.dirty_at`; pg_cron pings `/api/cron/listings-bot` once edits are 2 minutes quiet or a reminder is due, and the daily cron runs it as a safety net. Reminders (`listing_bot_reminders`, Eastern schedules in `schedule.ts`) are managed by the admin (`LISTINGS_BOT_ADMIN_IDS`) in a private chat via Claude tools in `agent.ts` — the only place a model runs. **Pause switch:** while `listing_bot_state.paused_at` is set, `runListingsBot` posts nothing to the group (change notices, scheduled reminders and follow-ups all stop; the webhook still records reactions and replies); set it to null to resume. Hallucination guards to keep: no model output goes to the group on its own (everything posted there is code-rendered), and every mutating tool pushes a receipt built from the row it wrote, which the webhook appends to the reply as "Confirmed by the system". The group is linked by the admin sending `/setgroup` in it. **Ad-update acknowledgements** (`acks.ts`): every change post is a `listing_bot_tasks` row and tags the ad posters among the reminder list (`listing_bot_members` rows with `remind`, added by the admin as `/add @username`; since bots can't resolve usernames, `user_id` is filled in when that person first posts or reacts in the group; admins are never asked). Any reaction to the change post or to a reminder covering it writes `listing_bot_acks`, and so does a "done"-style text from someone on the list (rule-based `isConfirmation`, no model; a reply acks what that post covered, a standalone text acks every open change posted before it; the bot 👍s texts it counted); a reaction from an admin (`LISTINGS_BOT_ADMIN_IDS`, i.e. Vineet) closes the tasks that post covers for the whole team; until everyone asked has reacted, one combined reminder (`listing_bot_state.nag_next_at`) goes out every 2 hours, 8 AM–6 PM ET, tagging only who is missing. A scheduled reminder with `needs_confirmation` joins the same loop: each firing tags the list and becomes a `kind='reminder'` task (its next firing closes the previous unconfirmed one), and the follow-up repeats its text. Needs the bot to be a group **admin** and the webhook registered with `allowed_updates=["message","message_reaction","chat_member"]`.
- `reconciliation/parsers.ts` — Zelle bank-file vs tenant matching rules.
- `analytics/collections.ts` — historic rent-collection reporting for `/reports`.

## Data

Supabase migrations in `supabase/migrations/` (timestamped SQL). Core tables: `properties`, `rooms`, `tenants`, `tenancies`, `leaseholders`, `payments`, plus ledger side-tables (`tenancy_charges`, `credit_allocations`), `cleaning_records`/`cleaners`, `credentials` (+ access log), reconciliation tables, `notification_recipients`/`room_change_events`, rent-reminder batches, `email_log` (+ `channel`), `email_queue` (deferred Resend sends), `audit_log`, `telegram_chat_messages`. RLS is on.

## Commands

- `npm run dev` / `build` / `start` / `lint`
- `npm run db:push` — apply migrations (`supabase db push`)
- `npm run db:types` — regenerate `src/lib/supabase/types.ts` from the linked project

## Environment

See `.env.example`. Required: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Feature-gated: Resend (`RESEND_*`), Gmail (`GMAIL_*`), MS Graph (`MS_*`), Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ALLOWED_TELEGRAM_USER_IDS`), listings bot (`LISTINGS_BOT_TOKEN`, `LISTINGS_BOT_WEBHOOK_SECRET`, `LISTINGS_BOT_ADMIN_IDS`), `ANTHROPIC_API_KEY`, cron (`CRON_SECRET`), inventory API (`INVENTORY_API_KEY`), tenants API (`TENANTS_API_KEY`), credentials API (`CREDENTIALS_API_KEY`), projects API (`PROJECTS_API_KEY`), sales KPIs API (`SALES_KPIS_API_KEY`), application invites API (`APPLICATIONS_API_KEY`, shared with the website), `NEXT_PUBLIC_SITE_URL`, `SIGN_ORIGIN` (neutral no-"hive" domain for lease-signing links; NY sends refuse without it, and that host serves only `/sign/*`).
