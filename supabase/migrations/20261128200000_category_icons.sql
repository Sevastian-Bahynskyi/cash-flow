-- Clearer category glyphs: write the icon kit's short keys where the old stored name drew a poor match.
-- Each row only changes while it still holds the old name, so a re-run or a later user pick is left alone.

alter table public.categories disable trigger categories_protect_system_trg;

-- System categories (user_id is null).
update public.categories set icon = 'bills' where user_id is null and parent_id is null and name = 'Bills' and icon = 'file-invoice-dollar';
update public.categories set icon = 'drama' where user_id is null and parent_id is null and name = 'Entertainment' and icon = 'film';
update public.categories set icon = 'care' where user_id is null and parent_id is null and name = 'Family & Care' and icon = 'account-heart-outline';
update public.categories set icon = 'pulse' where user_id is null and parent_id is null and name = 'Health' and icon = 'heart-pulse';
update public.categories set icon = 'income' where user_id is null and parent_id is null and name = 'Income' and icon = 'cash-plus';
update public.categories set icon = 'dots' where user_id is null and parent_id is null and name = 'Other' and icon = 'dots-grid';
update public.categories set icon = 'car' where user_id is null and parent_id is null and name = 'Transport' and icon = 'car-side';
update public.categories set icon = 'takeoff' where user_id is null and parent_id is null and name = 'Travel' and icon = 'plane-departure';

update public.categories set icon = 'dining' where user_id is null and name = 'Restaurants' and icon = 'storefront-outline'
  and parent_id in (select id from public.categories where user_id is null and parent_id is null and name = 'Food');

update public.categories c set icon = v.icon
from (values ('Benefits', 'school-outline', 'aid'), ('Bonus', 'gift-outline', 'award'), ('Interest', 'chart-line', 'percent'),
             ('Refund', 'cash-refund', 'refund'), ('Salary', 'briefcase-outline', 'cash')) as v(name, old, icon)
where c.user_id is null and c.name = v.name and c.icon = v.old
  and c.parent_id in (select id from public.categories where user_id is null and parent_id is null and name = 'Income');

update public.categories set icon = 'bank' where user_id is null and name = 'Transfer' and icon = 'bank-transfer'
  and parent_id in (select id from public.categories where user_id is null and parent_id is null and name = 'Transfers');

-- The owner's own categories.
update public.categories set icon = 'palm' where user_id is not null and name = 'Holidaypay' and icon = 'airplane'
  and parent_id in (select id from public.categories where parent_id is null and name = 'Income');

update public.categories c set icon = v.icon
from (values ('Entertainment', 'champagne-glasses', 'ticket'), ('Food', 'utensils', 'cutlery'), ('Shopping', 'bag-shopping', 'handbag'),
             ('Stay', 'house', 'bed'), ('Transport', 'train', 'bus')) as v(name, old, icon)
where c.user_id is not null and c.name = v.name and c.icon = v.old
  and c.parent_id in (select id from public.categories where parent_id is null and name = 'Travel');

alter table public.categories enable trigger categories_protect_system_trg;

-- Bills override pointed at a plain document.
update public.category_overrides o set icon = 'bills'
where o.icon = 'file-document-outline'
  and o.category_id in (select id from public.categories where user_id is null and parent_id is null and name = 'Bills');
