import { createContext, useContext, useDeferredValue, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';
import type { Model } from '@/core/data/model';
import { indexTransactions, normalizeSearch } from '@/core/data/search';
import { countryName } from '@/core/domain/trips';
import { PARTNER } from '@/core/partner';
import { Btn, Empty, Header, List, NavRow, Panel, Screen, Sec } from '@/ui/kit/ui';
import { TxRow, Gate, useDetail } from '@/ui/kit/money';
import { dates } from './TripsKit';

type Link = { name: string; icon: string; href: string; sub?: string; keywords: string };

function destinations(m: Model): Link[] {
  const links: Link[] = [];
  function add(name: string, icon: string, href: string, aliases = '', sub?: string): void {
    links.push({ name, icon, href, sub, keywords: normalizeSearch([name, aliases, sub].join(' ')) });
  }
  if (m.tx.length) add('Change category', 'tag', '/spending-transactions?edit=cat', 'edit fix correct recategorize category transaction purchase change categories');
  if (m.tx.length) add('Split purchase', 'split', '/spending-transactions?edit=split', 'divide parts split transaction expense share');
  if (m.tx.length) add('Travel expenses', 'plane', '/spending-transactions?filter=travel', 'trips vacation holiday spending abroad travel purchases costs');
  if (m.tx.length) add('Shared spending', 'shared', '/spending-transactions?shared=1', 'joint expenses purchases shared transactions');
  if (m.inbox.length) add('To check', 'check', '/spending-transactions?review=1', 'inbox review confirm suggestions', m.inbox.length + ' waiting');
  add('Accounts & sync', 'bank', '/bank', 'retry refresh missing purchase transaction bank access renew balances sync now');
  if (m.tx.length) add('Your purchases', 'profile', '/spending-transactions?filter=mine', 'personal expenses mine yours spending');
  add('Activity', 'list', '/activity', 'all transactions history');
  add('New trip', 'add', '/trips?new=1', 'add start create plan trip set dates');
  add('New savings goal', 'add', '/bank?goal=new', 'add create target');
  add('Budgets', 'budgets', '/budgets', 'add set change edit budget limits personal money left');
  add('Shared budgets', 'budgets', '/budgets?scope=shared', 'joint limits');
  add('Cycle', 'cycle', '/cycle', 'payday salary income savings');
  add('Spending breakdown', 'where', '/where', 'where it went report analytics chart categories');
  add('Spending map', 'map', '/map', 'places cities locations');
  add('Savings plan', 'sack', '/budgets-plan', 'projected savings save cycle');
  add('Shared overview', 'shared', '/shared', 'pot joint account top ups contributions ' + PARTNER);
  add('Trips', 'plane', '/trips', 'travel bookings vacation holiday abroad');
  add('People & debts', 'shared', '/people', 'loans lent owed borrowed friends contacts');
  add('Add person', 'profile', '/people?new=person', 'new contact');
  add('New debt', 'loan', '/people?new=debt', 'add loan borrow lend');
  add('Settings', 'settings', '/settings', 'preferences profile name sign out logout');
  add('Savings goals', 'savings', '/bank', 'account target');
  add('Cards', 'card', '/cards', 'owner payment');
  add('Categories', 'tag', '/categories', 'edit manage category');
  add('New category', 'add', '/categories?category=new', 'create add category');
  add('Merchant rules', 'rule', '/rules', 'shops automatic categorization always');
  add('New rule', 'add', '/rules?rule=new', 'create add merchant');
  add('Export', 'export', '/settings?export=1', 'transactions download csv pdf statement');
  add('How Cashflow works', 'help', '/guide', 'guide help tutorial onboarding');

  for (const t of m.t.trips) add(t.name, 'plane', '/trip?id=' + encodeURIComponent(t.id),
    'trip travel', [t.country_iso && countryName(t.country_iso), dates(t.start_on, t.end_on)].filter(Boolean).join(' · '));
  for (const cycle of m.cycles) {
    const start = encodeURIComponent(cycle.startOn);
    const end = cycle.endOnExclusive ? '&until=' + encodeURIComponent(cycle.endOnExclusive) : '';
    add(cycle.name + ' cycle', 'cal', '/spending-transactions?from=' + start + end,
      'transactions history salary ' + cycle.startOn, dates(cycle.startOn, cycle.endInclusive));
  }
  const sharedCategories = new Set(m.t.shared_budgets.map((b) => b.category_id));
  for (const c of m.cats) {
    const id = encodeURIComponent(c.id);
    add(c.name, c.icon ?? 'tag', '/categories?category=' + id, 'edit', 'Category');
    if (m.hasSalary && !m.incomeParents.has(c.parent_id ?? c.id) && !m.isTransfer(c.id)) {
      add(c.name, c.icon ?? 'budgets', '/budget-detail?cat=' + id, 'personal spending limits edit set', 'Budget');
      if (sharedCategories.has(c.id)) add(c.name, c.icon ?? 'budgets', '/budget-detail?scope=shared&cat=' + id, 'joint limits', 'Shared budget');
    }
  }
  for (const p of m.t.transfer_people) {
    if (!p.alias_of && (!p.kind || p.kind === 'settle_up' || p.kind === 'family')) {
      add(p.name, 'profile', '/people?person=' + encodeURIComponent(p.id), 'contact', 'Person');
    }
  }
  for (const d of m.debts) add(d.name, d.kind, '/people?debt=' + encodeURIComponent(d.id), 'loan owed', 'Debt');
  for (const goal of m.t.savings_accounts) add(goal.name, 'savings', '/bank?goal=' + encodeURIComponent(goal.id), '', 'Savings goal');
  for (const r of m.t.merchant_category_rules) add(r.canonical_merchant || r.pattern, 'rule', '/rules?rule=' + encodeURIComponent(r.id), r.pattern, 'Merchant rule');
  for (const account of m.t.bank_accounts) if (account.name) add(account.name, 'bank', '/bank', account.role, 'Bank account');
  for (const card of m.t.payment_cards) add(card.label || card.bank || 'Card', 'card', '/cards', card.bank ?? '', 'Card · ' + card.suffix);
  return links;
}

function IndexedResults({ m, query }: { m: Model; query: string }): React.JSX.Element {
  const links = useMemo(() => destinations(m), [m]);
  const find = useMemo(() => indexTransactions(m), [m]);
  return <Results key={query} m={m} query={query} links={links} find={find} />;
}

function Results({ m, query, links, find }: {
  m: Model; query: string; links: Link[]; find: ReturnType<typeof indexTransactions>;
}): React.JSX.Element {
  const open = useDetail();
  const [linkLimit, setLinkLimit] = useState(4);
  const [limit, setLimit] = useState(24);
  const q = normalizeSearch(query);
  const matches = useMemo(() => {
    if (!q) return links.slice(0, 6);
    const words = q.split(' ');
    const rank = (l: Link): number => {
      const title = normalizeSearch(l.name);
      return title === q ? 0 : title.startsWith(q) ? 1 : title.includes(q) ? 2 : 3;
    };
    return links.filter((l) => words.every((word) => l.keywords.includes(word))).sort((a, b) => rank(a) - rank(b));
  }, [links, q]);
  const rows = useMemo(() => find(query), [find, query]);
  const shared = /\b(shared|joint|our|ours)\b/.test(q);
  const mine = /\b(personal|mine|my|your|yours|own|private)\b/.test(q);
  const visible = q ? matches.slice(0, linkLimit) : matches;
  return (
    <Screen header={<Header title="Search" />}>
      {!m.tx.length && !q ? <Panel><Empty title="No transactions yet" sub="You can still search for settings and actions." /></Panel> : null}
      {matches.length ? <>
        <Sec>{q ? 'Places & actions' : 'Quick actions'}</Sec>
        <List>{visible.map((link, i) => <NavRow key={link.href + i} {...link} />)}</List>
        {visible.length < matches.length ? <Btn kind="link" label={`More places & actions (${matches.length - linkLimit})`} onPress={() => setLinkLimit(linkLimit + 16)} /> : null}
      </> : null}
      {rows.length ? <>
        <Sec>{q ? 'Transactions' : 'Recent transactions'}</Sec>
        <List>{rows.slice(0, q ? limit : 5).map((t) => (
          <TxRow key={t.id} m={m} t={t} showDate scope={shared ? 'shared' : 'personal'} personalOnly={mine}
            onOpen={(row) => { Keyboard.dismiss(); open(row); }} />
        ))}</List>
        {q && rows.length > limit ? <Btn kind="ghost" label="Show more transactions" onPress={() => setLimit(limit + 24)} /> : null}
      </> : null}
      {!rows.length && !matches.length ? <Panel><Empty title="No results" sub={m.tx.length ? 'Try a merchant, an amount, yesterday or travel expenses.' : 'Try accounts, trips or settings.'} /></Panel> : null}
    </Screen>
  );
}

export const SearchQuery = createContext('');

export default function Search(): React.JSX.Element {
  const query = useDeferredValue(useContext(SearchQuery));
  return <Gate>{(m) => <IndexedResults m={m} query={query} />}</Gate>;
}
