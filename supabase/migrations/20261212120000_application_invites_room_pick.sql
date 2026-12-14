-- Room picks from hiveny.com/apply-now: invites the portal makes itself when a
-- paid applicant chose their own room (not links sent by the team).
--
-- * Only one open room pick can hold a room at a time, so two applications
--   that pick the same room in the same moment can't both get an agreement
--   (the second insert fails and that applicant is told the room is gone).
-- * Their agreement send skips the automatic room transfer: the email was
--   typed on the website, not chosen by the team.
alter table public.application_invites
  add column if not exists room_pick boolean not null default false;

create unique index if not exists application_invites_open_room_pick_idx
  on public.application_invites (room_id)
  where room_pick and status = 'sent';
