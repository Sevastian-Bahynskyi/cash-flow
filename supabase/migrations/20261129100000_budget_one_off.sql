-- One-off budgets (owner, 29 Nov 2026): a budget change can be "just this cycle" or "from now on".
-- usual_minor null = this cycle's amount is the usual one and carries over. A value = this cycle is a one-off and the
-- next cycle starts with usual_minor instead. 0 = a one-off budget that does not carry over at all.
-- The carry-over copies the usual amount and leaves usual_minor null in the new cycle. Safe to run again.
alter table public.budgets
  add column if not exists usual_minor bigint check (usual_minor >= 0);

alter table public.shared_budgets
  add column if not exists usual_minor bigint check (usual_minor >= 0);

create or replace function public.copy_previous_cycle_budgets()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_salary_id uuid;
begin
  if new.is_salary is distinct from true or new.kind <> 'income' then
    return new;
  end if;

  select t.id
    into previous_salary_id
  from public.transactions t
  where t.user_id = new.user_id
    and t.is_salary = true
    and t.occurred_on < new.occurred_on
    and t.id <> new.id
  order by t.occurred_on desc, t.created_at desc
  limit 1;

  if previous_salary_id is null then
    return new;
  end if;

  perform set_config('app.budget_change_reason', 'carry_over', true);

  insert into public.budgets (user_id, category_id, salary_cycle_id, amount_minor)
  select
    new.user_id,
    b.category_id,
    new.id,
    coalesce(b.usual_minor, b.amount_minor)
  from public.budgets b
  where b.user_id = new.user_id
    and b.salary_cycle_id = previous_salary_id
    and coalesce(b.usual_minor, b.amount_minor) <> 0
  on conflict (user_id, category_id, salary_cycle_id)
  -- The row now holds the usual amount, so it is no longer a one-off.
  do update set amount_minor = excluded.amount_minor, usual_minor = null;

  return new;
end;
$$;

create or replace function public.copy_previous_cycle_shared_budgets()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_salary_id uuid;
begin
  if new.is_salary is distinct from true or new.kind <> 'income' then
    return new;
  end if;

  select t.id
    into previous_salary_id
  from public.transactions t
  where t.user_id = new.user_id
    and t.is_salary = true
    and t.occurred_on < new.occurred_on
    and t.id <> new.id
  order by t.occurred_on desc, t.created_at desc
  limit 1;

  if previous_salary_id is null then
    return new;
  end if;

  insert into public.shared_budgets (user_id, category_id, salary_cycle_id, amount_minor, notes)
  select new.user_id, b.category_id, new.id, coalesce(b.usual_minor, b.amount_minor), b.notes
  from public.shared_budgets b
  where b.user_id = new.user_id
    and b.salary_cycle_id = previous_salary_id
    and coalesce(b.usual_minor, b.amount_minor) <> 0
  on conflict (user_id, category_id, salary_cycle_id) do nothing;

  return new;
end;
$$;
