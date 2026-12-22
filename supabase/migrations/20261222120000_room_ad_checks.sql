-- Ad link check (src/lib/ad-check.ts): an hour after an ad link is saved the
-- portal opens it and makes sure it lands on a live SpareRoom ad. A link that
-- doesn't is flagged 'bad' with the reason, shown to the poster and beside
-- the ad on Inventory.
alter table public.room_ads
  add column if not exists check_status text
    check (check_status in ('ok', 'bad')),
  add column if not exists check_problem text,
  add column if not exists checked_at timestamptz,
  add column if not exists check_attempts integer not null default 0,
  add column if not exists check_due_at timestamptz not null
    default (now() + interval '1 hour');

-- Ads already on file are checked on the first run rather than in an hour.
update public.room_ads set check_due_at = now() where checked_at is null;

create index if not exists room_ads_check_due_idx
  on public.room_ads (check_due_at)
  where checked_at is null;

-- pg_cron pings /api/cron/ad-checks every 10 minutes, only when a check is
-- due. URL and CRON_SECRET come from Vault, as for charge-notices.
select cron.schedule(
  'ad-checks',
  '*/10 * * * *',
  $cron$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'portal_url')
           || '/api/cron/ad-checks',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 60000
  )
  where exists (
    select 1 from public.room_ads
     where checked_at is null
       and check_due_at <= now()
       and check_attempts < 6
  );
  $cron$
);
