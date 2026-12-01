-- Sales KPIs from raw activity. The agents (Grok, muse, ...) post what
-- happened on the listing site (conversations, messages, the "Rejected"
-- label) to /api/sales-kpis/activity, and the portal derives every KPI from
-- it with one rule set (src/lib/sales-kpi-derive.ts) instead of trusting each
-- agent's own daily totals. Runs beside the daily totals in sales_kpi_days
-- until the page is switched over.
--
-- A thread is one conversation with one renter; it is keyed by the site's own
-- conversation reference inside its account + platform + agent, and a message
-- by the site's message reference inside its thread, so re-sending either is
-- harmless.

create table if not exists public.sales_kpi_threads (
  id uuid primary key default gen_random_uuid(),
  account_key text not null check (length(account_key) between 1 and 100),
  account_name text not null check (length(trim(account_name)) between 1 and 100),
  platform text not null default '' check (length(platform) <= 60),
  agent text not null check (length(agent) between 1 and 60),
  thread_ref text not null check (length(thread_ref) between 1 and 300),
  lead text not null check (length(lead) between 1 and 120),
  -- The ad the renter wrote about: its street address, ad number, unit.
  address text,
  ad_ref text,
  unit text,
  unit_style text,
  -- Set while the thread carries the team's "Rejected" label.
  rejected_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint sales_kpi_threads_key unique (account_key, platform, agent, thread_ref)
);

create table if not exists public.sales_kpi_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.sales_kpi_threads (id) on delete cascade,
  -- The site's message id, or a hash of direction + time + text when it has none.
  message_ref text not null check (length(message_ref) between 1 and 300),
  -- 'in' = the renter wrote, 'out' = we wrote.
  direction text not null check (direction in ('in', 'out')),
  sent_at timestamptz not null,
  body text not null default '',
  -- The site's automatic reply: never counts as a reply from us.
  is_auto boolean not null default false,
  constraint sales_kpi_messages_key unique (thread_id, message_ref)
);
create index if not exists sales_kpi_messages_sent_at_idx on public.sales_kpi_messages (sent_at);

-- When the account last sent raw activity, and when a "this account has gone
-- quiet" alert last went out (cleared as soon as data arrives again).
alter table public.sales_kpi_streams
  add column if not exists activity_received_at timestamptz,
  add column if not exists stale_alerted_at timestamptz;

alter table public.sales_kpi_threads enable row level security;
alter table public.sales_kpi_messages enable row level security;

-- Read-only in the portal behind 'sales_kpis' (these hold renters' messages);
-- written only by the API through the service role.
drop policy if exists "sales_kpis read sales_kpi_threads" on public.sales_kpi_threads;
create policy "sales_kpis read sales_kpi_threads" on public.sales_kpi_threads
  for select to authenticated
  using ((select public.has_portal_permission('sales_kpis')));
drop policy if exists "sales_kpis read sales_kpi_messages" on public.sales_kpi_messages;
create policy "sales_kpis read sales_kpi_messages" on public.sales_kpi_messages
  for select to authenticated
  using ((select public.has_portal_permission('sales_kpis')));

-- Quiet-account check, once a day at 17:00 UTC (noon Eastern in winter, 1 PM
-- in summer): the agents post in the morning, so by then a missed day shows.
-- Same Vault secrets as the charge-notices job (portal_url, cron_secret).
select cron.schedule(
  'sales-kpi-watch',
  '0 17 * * *',
  $cron$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'portal_url')
           || '/api/cron/sales-kpi-watch',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 60000
  );
  $cron$
);
