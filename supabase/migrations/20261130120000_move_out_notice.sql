-- Move-out notice: the day before a tenant's move-out date they get a text and
-- an email asking them to clear the fridge/freezer and any big trash from
-- their room (src/lib/move-out-notice.ts, run by the daily cron).
--
-- move_out_notice_sent_at marks the tenancy as notified so it is sent once.
-- Changing the move-out date re-arms it, here in a trigger so every write path
-- (Rent Tracker, transfers, Telegram bot, scripts) behaves the same.

alter table public.tenancies
  add column if not exists move_out_notice_sent_at timestamptz;

comment on column public.tenancies.move_out_notice_sent_at is
  'When the day-before move-out notice (text + email) went out; null = not sent. Cleared when move_out_date changes.';

create or replace function public.tenancies_rearm_move_out_notice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.move_out_date is distinct from old.move_out_date then
    new.move_out_notice_sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists tenancies_rearm_move_out_notice on public.tenancies;
create trigger tenancies_rearm_move_out_notice
  before update on public.tenancies
  for each row execute function public.tenancies_rearm_move_out_notice();
