-- The ad link check covers rooms in Inventory only. Clear the results the
-- first run recorded for ads on rooms that are not listed, and make the
-- scheduled ping look at listed rooms only (same rule as the Inventory page).
update public.room_ads a
set check_status = null, check_problem = null, checked_at = null,
    check_attempts = 0
from public.rooms r
join public.properties p on p.id = r.property_id
where r.id = a.room_id
  and not (
    r.pending_tenant = false
    and p.archived_at is null
    and (
      r.status = 'available'
      or (r.status = 'occupied'
          and r.available_from >= (now() at time zone 'America/New_York')::date)
    )
  );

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
    select 1
      from public.room_ads a
      join public.rooms r on r.id = a.room_id
      join public.properties p on p.id = r.property_id
     where a.checked_at is null
       and a.check_due_at <= now()
       and a.check_attempts < 6
       and r.pending_tenant = false
       and p.archived_at is null
       and (
         r.status = 'available'
         or (r.status = 'occupied'
             and r.available_from >= (now() at time zone 'America/New_York')::date)
       )
  );
  $cron$
);
