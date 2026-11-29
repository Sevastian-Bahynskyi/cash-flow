-- Signals for trips: the card's merchant code, the currency a card payment was really made in,
-- a purchase tied to a trip by hand, and chain names whose city is only a guess. Safe to run again.

-- Card merchant code from the bank row (Lunar has it, Revolut does not).
alter table public.transactions add column if not exists mcc text;

-- "Count it in this trip": a purchase tied to one trip whatever its date (a flight booked two months before).
alter table public.transactions add column if not exists trip_id uuid references public.trips(id) on delete set null;
create index if not exists transactions_trip_idx on public.transactions (trip_id) where trip_id is not null;

-- A chain or brand name with no branch city in it (Carrefour, McDonald's, Lime): its city is a guess, not evidence.
alter table public.merchant_places add column if not exists chain boolean not null default false;

-- Backfill the merchant code on every row linked to a bank row (manual history too: it is not currency data).
update public.transactions t
set mcc = b.mcc
from public.bank_transactions b
where t.bank_transaction_id = b.id and b.mcc is not null and t.mcc is distinct from b.mcc;

-- Bank-made rows on a EUR account are EUR.
update public.transactions t
set currency_code = 'EUR'
from public.bank_transactions b
join public.bank_accounts a on a.id = b.account_id
where t.bank_transaction_id = b.id and t.source = 'bank' and a.currency = 'EUR' and t.currency_code <> 'EUR';

-- Revolut card payments abroad carry only a rate (foreign units per DKK), not the currency: read it from the rate.
-- Keep the ranges in step with cardCurrency in supabase/functions/_shared/sync/ledger.ts.
-- SEK and NOK overlap, so they stay DKK. Hand-entered rows keep their own currency data.
with fx as (
  select b.id,
         (b.raw->'exchange_rate'->>'exchange_rate')::numeric as rate,
         case when b.raw->'exchange_rate'->'instructed_amount'->>'currency' = b.currency
              then abs((b.raw->'exchange_rate'->'instructed_amount'->>'amount')::numeric)
              else abs((b.raw->'transaction_amount'->>'amount')::numeric) end as local_amount
  from public.bank_transactions b
  where jsonb_typeof(b.raw->'exchange_rate') = 'object'
    and (b.raw->'exchange_rate'->>'exchange_rate')::numeric > 0
    and b.currency = 'DKK'
), guess as (
  select id, rate, local_amount,
         case when 1 / rate between 7.40 and 7.53 then 'EUR'
              when 1 / rate between 6.00 and 7.20 then 'USD'
              when 1 / rate between 8.35 and 9.40 then 'GBP'
              when 1 / rate between 7.70 and 8.25 then 'CHF'
              when 1 / rate between 1.60 and 1.90 then 'PLN' end as code
  from fx
)
update public.transactions t
set currency_code = g.code,
    original_amount_minor = round(g.local_amount * g.rate * 100),
    fx_rate = round(1 / g.rate, 6)
from guess g
where t.bank_transaction_id = g.id and t.source = 'bank' and g.code is not null and g.local_amount > 0;
