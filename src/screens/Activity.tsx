import { useMemo, useState } from 'react';
import DateTimePicker from '@react-native-community/datetimepicker';
import { TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useStore, write } from '@/core/data/store';
import type { Model } from '@/core/data/model';
import type { TransactionRow } from '@/core/data/types';
import { indexTransactions, isTravel } from '@/core/data/search';
import { DebtSuggestions } from './Debts';
import { addDays, dayLabel, kr, parseYmd, shortDate, ymd } from '@/core/fmt';
import { C, F } from '@/ui/kit/theme';
import { Btn, Empty, Header, Icon, IconBtn, List, NavRow, Panel, Press, Screen, Sec, Seg, SettingsButton, Sheet, T, tap, useToast } from '@/ui/kit/ui';
import { DayList, Gate, listSpend, SyncLine, TxRow, useDetail } from '@/ui/kit/money';
import { TripNow } from './TripsKit';

type Filter = 'all' | 'mine' | 'shared' | 'travel';

const SEARCH_IN = FadeInUp.duration(200);
const SEARCH_OUT = FadeOut.duration(120);
const LIST_SWAP = FadeIn.duration(200);

/** Unsure rows from the last 30 days: the best guess already counts, one tap confirms it. */
function Inbox({ m }: { m: Model }) {
  const store = useStore();
  const toast = useToast();
  const open = useDetail();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const items = m.inbox;
  if (!items.length) return <Panel><Empty title="All caught up" sub="No purchases need checking." /></Panel>;
  const review = (ids: string[], needs: boolean) => write(store, ['transactions'], () => supabase.from('transactions').update({ needs_review: needs }).in('id', ids));
  const undo = (ids: string[]) => () => { review(ids, true).catch((e: unknown) => toast(e instanceof Error ? e.message : 'Not saved.', undefined, 'error')); };
  const confirm = async (ids: string[]): Promise<void> => {
    setBusy(ids.length > 1 ? 'all' : ids[0]!);
    try { await review(ids, false); toast(ids.length > 1 ? `Confirmed ${ids.length}` : 'Confirmed', undo(ids)); }
    catch (e) { toast(e instanceof Error ? e.message : 'Not saved.', undefined, 'error'); } finally { setBusy(null); }
  };
  const ready = items.filter((t) => t.category_id).map((t) => t.id);
  return (
    <>
      <Sec right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {ready.length > 1 ? <Btn kind="link" label="All look right" disabled={Boolean(busy)} onPress={() => void confirm(ready)} /> : null}
          <Press accessibilityRole="button" accessibilityLabel="How the Inbox works" hitSlop={12} onPress={() => { tap(); router.push('/guide?page=2'); }}>
            <Icon name="help" size={19} color={C.ink3} />
          </Press>
        </View>
      }>Categories</Sec>
      <List animate>{items.map((t) => (
        <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}><TxRow t={t} m={m} onOpen={open} /></View>
          <View style={{ paddingRight: 10 }}>
            {t.category_id
              ? <Btn kind="ghost" label={busy === t.id ? '…' : 'Yes'} accessibilityLabel={`Confirm ${t.name}`} disabled={Boolean(busy)} onPress={() => void confirm([t.id])} />
              : <Btn kind="ghost" label="Pick" accessibilityLabel={`Pick a category for ${t.name}`} onPress={() => open(t)} />}
          </View>
        </View>
      ))}</List>
    </>
  );
}

function PickDay({ day, today, onPick, close }: {
  day?: string; today: string; onPick: (day?: string) => void; close: () => void;
}): React.JSX.Element {
  const [picked, setPicked] = useState(day ?? today);
  return (
    <Sheet open title="Show activity" onClose={close}>
      <List>{[
        <Btn key="all" kind="link" label="All days" onPress={() => onPick()} />,
        <Btn key="today" kind="link" label="Today" onPress={() => onPick(today)} />,
        <Btn key="yesterday" kind="link" label="Yesterday" onPress={() => onPick(addDays(today, -1))} />,
      ]}</List>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <T k="strong">Choose a date</T>
        <DateTimePicker value={parseYmd(picked)} maximumDate={parseYmd(today)} mode="date" display="compact" themeVariant="dark"
          accessibilityLabel="Choose a date" onChange={(_, date) => { if (date) setPicked(ymd(date)); }} />
      </View>
      <Btn label={`Show ${shortDate(picked)}`} onPress={() => onPick(picked)} />
    </Sheet>
  );
}

function Transactions({ m }: { m: Model }): React.JSX.Element {
  const params = useLocalSearchParams<{ cat?: string; shared?: string; from?: string; until?: string; cycle?: string; scope?: string; filter?: string; edit?: string }>();
  const drillDown = usePathname() === '/spending-transactions';
  const open = useDetail();
  const store = useStore();
  const catParam = params.cat === 'uncategorized' || (params.cat && m.byId.has(params.cat)) ? params.cat : undefined;
  const validDate = (value: string | undefined): string | undefined =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && ymd(parseYmd(value)) === value ? value : undefined;
  const [day, setDay] = useState<string>();
  const [picking, setPicking] = useState(false);
  const from = day ?? validDate(params.from);
  const until = day ? addDays(day, 1) : validDate(params.until);
  const intent = params.edit === 'cat' || params.edit === 'split' ? params.edit : undefined;
  const [filter, setFilter] = useState<Filter>(params.shared === '1' ? 'shared'
    : params.filter === 'travel' || params.filter === 'mine' ? params.filter : 'all');
  const scope = params.scope === 'shared' || (!catParam && filter === 'shared') ? 'shared' : 'personal';
  const personalOnly = filter === 'mine';
  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [shown, setShown] = useState(1);
  const find = useMemo(() => searchOpen ? indexTransactions(m) : null, [m, searchOpen]);
  const scoped = useMemo(() => {
    const rows = find && q.trim() ? find(q) : [...m.tx].reverse();
    return rows.filter((t) => {
      if ((from && t.occurred_on < from) || (until && t.occurred_on >= until)) return false;
      if (intent && (t.is_shared_topup || t.movement === 'moved' || t.movement === 'ignore' || t.movement === 'topup')) return false;
      if (intent === 'split' && (t.kind !== 'expense' || (t.movement === 'person' && m.isTransfer(t.category_id)))) return false;
      if (catParam && !m.spendingIn(t, catParam, scope)) return false;
      if (filter === 'travel') return isTravel(m, t);
      if (filter === 'mine') return !t.is_shared_topup && t.movement !== 'topup' && (!m.sharedSome(t) || listSpend(m, t, catParam, scope, true) > 0);
      if (filter === 'shared') return m.sharedSome(t) && listSpend(m, t, catParam, 'shared') > 0;
      return true;
    });
  }, [m, catParam, from, until, filter, q, scope, find, intent]);

  const overview = !drillDown && !day && filter === 'all';
  const groups = useMemo(() => {
    if (from) return [];
    const cycles = [...m.cycles].reverse();
    const out: { key: string; title: string; rows: TransactionRow[] }[] = [];
    for (const c of cycles) {
      const rows = scoped.filter(m.inCycle(c));
      if (rows.length || (c === cycles[0] && overview)) out.push({ key: c.id, title: `${c.name} cycle`, rows });
    }
    const before = scoped.filter((t) => !m.cycles.length || t.occurred_on < (m.cycles[0]?.startOn ?? '0'));
    if (before.length) out.push({ key: 'pre', title: 'Before salary cycles', rows: before });
    return out;
  }, [m, scoped, from, overview]);
  const visible = groups.slice(0, q.trim() || catParam ? shown + 2 : shown);
  const travelId = filter === 'travel' ? m.cats.find((c) => c.level === 1 && c.name.toLowerCase() === 'travel')?.id : undefined;
  const total = useMemo(() => overview ? 0 : scoped.reduce((a, t) => a + listSpend(m, t, catParam, scope, personalOnly, travelId), 0),
    [m, scoped, catParam, scope, personalOnly, overview, travelId]);
  const catName = catParam === 'uncategorized' ? 'Uncategorized' : catParam ? m.byId.get(catParam)?.name : null;
  const cycle = m.cycles.find((item) => item.id === params.cycle) ?? m.current;
  const heading = day ? dayLabel(day) : from
    ? (until ? `${shortDate(from)} – ${shortDate(addDays(until, -1))}` : `Since ${shortDate(from)}`)
    : !overview ? 'All time' : cycle ? `${cycle.name} cycle, ${shortDate(cycle.startOn)} – ${shortDate(cycle.endInclusive)}` : undefined;
  const title = intent === 'cat' ? 'Change category' : intent === 'split' ? 'Split purchase'
    : catName ?? (drillDown && filter === 'shared' ? 'Shared spending' : drillDown && filter === 'travel' ? 'Travel expenses' : 'Activity');
  const showRows = (rows: TransactionRow[]): React.JSX.Element =>
    <DayList rows={rows} m={m} onOpen={(t) => open(t, intent)} categoryId={catParam} scope={scope} personalOnly={personalOnly} travelId={travelId} />;

  return (
    <Screen onRefresh={store.sync} header={
      <Header title={title} back={drillDown} sub={intent ? 'Choose a transaction' : heading}
        right={drillDown ? <IconBtn name={searchOpen ? 'close' : 'search'} label={searchOpen ? 'Close search' : 'Search'} onPress={() => { setSearchOpen(!searchOpen); setQ(''); }} />
          : <View style={{ flexDirection: 'row', gap: 10 }}>
            <IconBtn name="cal" label="Filter by date" onPress={() => setPicking(true)} />
            <SettingsButton />
          </View>} />
    }>
      {searchOpen ? (
        <Animated.View entering={SEARCH_IN} exiting={SEARCH_OUT} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, borderRadius: 16, paddingHorizontal: 14 }}>
          <Icon name="search" size={18} color={C.ink3} />
          <TextInput accessibilityLabel="Search transactions" autoFocus value={q} onChangeText={setQ} placeholder="Merchant, amount, category or date" placeholderTextColor={C.ink3} style={{ flex: 1, minHeight: 48, color: C.ink, fontFamily: F.body, fontSize: 16 }} autoCorrect={false} keyboardAppearance="dark" clearButtonMode="while-editing" returnKeyType="search" />
        </Animated.View>
      ) : null}
      {params.scope !== 'shared' ? <Seg<Filter> value={filter} onChange={(v) => { setFilter(v); setShown(1); }}
        options={catParam ? [['all', 'All'], ['mine', 'Yours'], ['shared', 'Shared']] : [['all', 'All'], ['mine', 'Yours'], ['shared', 'Shared'], ['travel', 'Travel']]} /> : null}
      {day ? <Btn kind="link" label="Show all days" onPress={() => setDay(undefined)} /> : null}
      {overview && m.inbox.length ? <Panel><NavRow href="/spending-transactions?review=1" icon="check" name="To check" sub="Review suggested categories" end={<T k="strong">{m.inbox.length}</T>} /></Panel> : null}
      {overview ? <TripNow m={m} activity /> : null}
      {overview && !m.inbox.length ? <DebtSuggestions m={m} compact /> : null}
      {filter === 'shared' && !catParam && !params.shared && !intent ? <Panel><NavRow href={from ? '/shared' : '/shared?period=all'} name="Shared overview" icon="shared" sub={from ? 'This cycle · Balance and contributions' : 'All time · Balance and contributions'} /></Panel> : null}
      {filter === 'travel' && !intent ? <Panel><NavRow href="/trips" name="Trips" icon="plane" sub="Travel dates and bookings" /></Panel> : null}
      {!drillDown ? <SyncLine compact /> : null}
      {!overview && !intent && scoped.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <T k="note">{scoped.length} {scoped.length === 1 ? 'transaction' : 'transactions'}</T>
        <T k="note">{scope === 'shared' ? 'Shared spending' : 'Your spending'} {kr(total)}</T>
      </View> : null}
      <Animated.View key={filter} entering={LIST_SWAP} style={{ gap: 12 }}>
        {!m.tx.length ? <Panel><Empty title="No transactions yet" sub="They arrive from your bank." /></Panel>
          : !scoped.length ? <Panel><Empty title="Nothing matches" sub={q.trim() ? 'Try another name or an amount.' : filter !== 'all' ? 'Choose All to see other transactions.' : 'No transactions in this period.'} /></Panel>
          : from ? showRows(scoped)
          : visible.map((g, i) => (
            <View key={g.key}>
              {i > 0 || !overview ? <Sec>{g.title}</Sec> : null}
              {g.rows.length ? showRows(g.rows) : <Panel><Empty title="Nothing yet this cycle" /></Panel>}
            </View>
          ))}
      </Animated.View>
      {!from && groups.length > visible.length ? <Btn kind="ghost" label="Load older" onPress={() => setShown((s) => s + 1)} /> : null}
      {overview && groups.length <= shown && shown > 1 ? <T k="note" style={{ textAlign: 'center' }}>Nothing older.</T> : null}
      {picking ? <PickDay day={day} today={m.today} close={() => setPicking(false)} onPick={(value) => { setDay(value); setPicking(false); }} /> : null}
    </Screen>
  );
}

export default function ActivityScreen(): React.JSX.Element {
  const { review } = useLocalSearchParams<{ review?: string }>();
  return <Gate>{(m) => review === '1' ? <Screen header={<Header back title="To check" />}><Inbox m={m} /><DebtSuggestions m={m} /></Screen> : <Transactions m={m} />}</Gate>;
}
