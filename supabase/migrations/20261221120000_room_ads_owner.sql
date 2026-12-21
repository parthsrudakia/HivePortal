-- An ad on Inventory can be removed only by the person who posted it (the
-- master account excepted). posted_by is a name snapshot that can change or
-- collide, so record the poster's user id too. Enforced in deleteRoomAd, not
-- RLS: the system still clears every ad on a room when the room is filled or
-- starts a new vacancy cycle, whoever triggers that.
alter table public.room_ads
  add column if not exists posted_by_user_id uuid
    references auth.users(id) on delete set null;

create index if not exists room_ads_posted_by_user_idx
  on public.room_ads (posted_by_user_id);

-- Existing ads: match the name snapshot back to the account it came from,
-- the same way currentPosterName builds it (display name, else full name,
-- else email). Left null when no account, or more than one, matches.
update public.room_ads a
set posted_by_user_id = m.user_id
from (
  select a2.id as ad_id, min(u.id::text)::uuid as user_id
  from public.room_ads a2
  join auth.users u
    on lower(trim(a2.posted_by)) = lower(coalesce(
         nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
         nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
         u.email))
  where a2.posted_by_user_id is null and a2.posted_by is not null
  group by a2.id
  having count(*) = 1
) m
where a.id = m.ad_id;
