-- The previous migration missed occupied rooms with no available-from date
-- (the comparison was null, so the row was skipped). Clear those too.
update public.room_ads a
set check_status = null, check_problem = null, checked_at = null,
    check_attempts = 0
from public.rooms r
join public.properties p on p.id = r.property_id
where r.id = a.room_id
  and a.checked_at is not null
  and not coalesce(
    r.pending_tenant = false
    and p.archived_at is null
    and (
      r.status = 'available'
      or (r.status = 'occupied'
          and r.available_from >= (now() at time zone 'America/New_York')::date)
    ),
    false
  );
