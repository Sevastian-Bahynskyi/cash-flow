-- Money put aside is not spending: Save Up becomes a Transfers child, so the app counts it as moved money.
-- Savings are now what is left of the salary, not a budget. Safe to run again.
alter table public.categories disable trigger categories_protect_system_trg;

update public.categories s
set parent_id = t.id, level = 2, color = t.color
from public.categories t
where s.user_id is null and lower(s.name) = 'save up'
  and t.user_id is null and t.level = 1 and lower(t.name) = 'transfers'
  and s.parent_id is distinct from t.id;

alter table public.categories enable trigger categories_protect_system_trg;
