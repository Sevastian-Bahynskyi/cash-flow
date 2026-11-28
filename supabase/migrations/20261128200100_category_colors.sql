-- Category colours (owner, 28 Nov 2026): one distinct hue per top-level category, light enough to read as a glyph on its own
-- 16% tint on the near-black UI. Same lightness and chroma across hues (OKLCH), so none shouts. Other stays neutral grey;
-- Rent, Transfers and Save Up's neighbours are told apart by chroma. Children always wear their parent's colour.
-- Matches system rows and the owner's own rows by name; safe to run again.
alter table public.categories disable trigger categories_protect_system_trg;

update public.categories c set color = v.color
from (values
  ('shopping', '#FC99AC'),
  ('family & care', '#EF9BD0'),
  ('entertainment', '#DBA2ED'),
  ('gifts', '#BDA8FC'),
  ('business', '#99B1FB'),
  ('transport', '#7ABAF7'),
  ('travel', '#6BCDE9'),
  ('doctor', '#6AD6CF'),
  ('income', '#6FDAA1'),
  ('health', '#9DDB87'),
  ('sport', '#C9DD6D'),
  ('save up', '#E6D271'),
  ('bills', '#F4BC69'),
  ('food', '#F7A470'),
  ('rent', '#D5B89D'),
  ('transfers', '#9FB4C6'),
  ('other', '#A8ABB1')
) as v(name, color)
where c.parent_id is null and lower(c.name) = v.name and c.color is distinct from v.color;

update public.categories c set color = p.color
from public.categories p
where c.parent_id = p.id and c.color is distinct from p.color;

alter table public.categories enable trigger categories_protect_system_trg;
