-- Two facts the raw activity feed needs to carry:
--   lead_ref     the listing site's own id for the renter, so one person
--                writing to several ads can be recognised as one person
--   time_approx  the site showed only the date for this message (it does once
--                a message is a few days old), so sent_at's clock time is a
--                placeholder: the message still counts on its day, but is left
--                out of first-reply timing
alter table public.sales_kpi_threads add column if not exists lead_ref text;
alter table public.sales_kpi_messages add column if not exists time_approx boolean not null default false;
