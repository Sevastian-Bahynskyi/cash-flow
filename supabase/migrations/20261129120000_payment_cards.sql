-- Payment cards: every card seen topping up an account, and whose it is (the owner says so in Settings).
-- Source of truth for card ownership; profiles.own_card_suffixes is kept equal to the owner = 'me' cards.
-- Telling a card's owner relabels that card's joint top-ups already mirrored.

create table if not exists public.payment_cards (
  user_id      uuid not null references auth.users(id) on delete cascade,
  suffix       text not null check (suffix ~ '^[0-9]{4}$'),
  owner        text check (owner in ('me', 'partner')), -- null = not told yet
  label        text,
  bank         text, -- where it was seen, e.g. 'revolut'
  seen_count   int not null default 0,
  last_seen_on date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, suffix)
);

alter table public.payment_cards enable row level security;

drop policy if exists payment_cards_select_own on public.payment_cards;
create policy payment_cards_select_own on public.payment_cards
  for select using (user_id = (select auth.uid()));

drop policy if exists payment_cards_insert_own on public.payment_cards;
create policy payment_cards_insert_own on public.payment_cards
  for insert with check (user_id = (select auth.uid()));

drop policy if exists payment_cards_update_own on public.payment_cards;
create policy payment_cards_update_own on public.payment_cards
  for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists payment_cards_delete_own on public.payment_cards;
create policy payment_cards_delete_own on public.payment_cards
  for delete using (user_id = (select auth.uid()));

create or replace function public.payment_cards_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists payment_cards_touch_updated_at_trg on public.payment_cards;
create trigger payment_cards_touch_updated_at_trg
  before update on public.payment_cards
  for each row execute function public.payment_cards_touch_updated_at();

-- Seed: every card in top-up remittances ("Apple Pay Top-Up by *NNNN"), owner not told. No guessing of partner cards.
insert into public.payment_cards (user_id, suffix, bank, seen_count, last_seen_on)
select s.user_id, s.suffix, max(s.bank), count(*), max(s.seen_on)
from (
  select b.user_id,
         substring(b.remittance from '\*([0-9]{4})') as suffix,
         lower(c.aspsp_name) as bank,
         coalesce(b.booking_date, b.value_date, b.transaction_date) as seen_on
  from public.bank_transactions b
  join public.bank_accounts a on a.id = b.account_id
  join public.bank_connections c on c.id = a.connection_id
  where b.bank_code = 'TOPUP'
    and b.status in ('BOOK', 'PDNG')
) s
where s.suffix is not null
group by s.user_id, s.suffix
on conflict (user_id, suffix) do nothing;

-- The hand-entered own list wins: those cards are 'me'.
insert into public.payment_cards (user_id, suffix, owner)
select p.user_id, s.suffix, 'me'
from public.profiles p
cross join lateral unnest(p.own_card_suffixes) as s(suffix)
where s.suffix ~ '^[0-9]{4}$'
on conflict (user_id, suffix) do update set owner = 'me';

-- Owner told: relabel that card's joint top-ups and rewrite the own list. Scoped to the row's user only.
create or replace function public.payment_cards_apply_owner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := coalesce(new.user_id, old.user_id);
begin
  -- A card the sync just saw (owner not told) changes nothing.
  if tg_op = 'INSERT' and new.owner is null then
    return null;
  end if;

  update public.profiles p
  set own_card_suffixes = coalesce(
    (select array_agg(pc.suffix order by pc.suffix) from public.payment_cards pc where pc.user_id = uid and pc.owner = 'me'),
    '{}')
  where p.user_id = uid;

  if tg_op = 'DELETE' or new.owner is null then
    return null;
  end if;

  update public.transactions t
  set is_shared_topup = true,
      shared_participant = case when new.owner = 'me' then 'me' else 'gf' end,
      name = case when new.owner = 'me' then 'Your top-up' else 'Partner''s top-up' end,
      reason = case when new.owner = 'me' then 'Your top-up into the joint account' else 'Partner''s top-up into the joint account' end
        || ' (card *' || new.suffix || ')',
      needs_review = false,
      reason_source = 'you'
  from public.bank_transactions b
  join public.bank_accounts a on a.id = b.account_id
  where t.user_id = new.user_id
    and t.source = 'bank'
    and t.bank_transaction_id = b.id
    and b.user_id = new.user_id
    and a.role = 'joint'
    and b.bank_code = 'TOPUP'
    and b.amount_minor > 0
    and substring(b.remittance from '\*([0-9]{4})') = new.suffix;

  return null;
end;
$$;

-- Created after the seed, so the migration itself relabels nothing.
drop trigger if exists payment_cards_apply_owner_trg on public.payment_cards;
create trigger payment_cards_apply_owner_trg
  after insert or update of owner or delete on public.payment_cards
  for each row execute function public.payment_cards_apply_owner();
