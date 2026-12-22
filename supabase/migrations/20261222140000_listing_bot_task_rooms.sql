-- The listings bot now names the rooms that changed, per ad poster, in its
-- group post and in the follow-up reminders. Each task keeps the rooms it
-- covers with the reminder-list members whose ads are on them:
--   [{ "title": "Singh Tower 606 · Room 2", "member_ids": [3] }, …]
alter table public.listing_bot_tasks
  add column if not exists rooms jsonb;
