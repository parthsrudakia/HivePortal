-- Past move-outs: a tick for "deposit given back" with the amount handed
-- over. A tally only: it posts nothing to the ledger and changes no balance.
-- Null amount = not ticked.
alter table public.tenancies
  add column if not exists deposit_returned_amount numeric(10, 2)
    check (deposit_returned_amount is null or deposit_returned_amount >= 0),
  add column if not exists deposit_returned_at timestamptz,
  add column if not exists deposit_returned_by text;
