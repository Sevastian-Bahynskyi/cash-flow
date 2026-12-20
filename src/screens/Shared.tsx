import { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore } from '@/core/data/store';
import type { Cycle, Model } from '@/core/data/model';
import { pot } from '@/core/data/pot';
import { kr, shortDate } from '@/core/fmt';
import { PARTNER } from '@/core/partner';
import { AuraPager, type AuraPage } from '@/ui/aura/AuraPager';
import { C } from '@/ui/kit/theme';
import { Btn, Disc, Empty, Header, Icon, List, Panel, Press, Row, Screen, Sec, Seg, T, tap } from '@/ui/kit/ui';
import { Gate, TxRow, useDetail } from '@/ui/kit/money';

type Per = 'cycle' | 'year' | 'all';
type Pot = ReturnType<typeof pot>;

/** The pot's aura page: what is left, and who put in what. */
function potPage(p: Pot, key: string, label: string, past: boolean): AuraPage {
  const empty = !p.totalTopupTotal && !p.sharedExpenseTotal;
  return {
    key, mood: 'shared', label, amountMinor: p.sharedBalance, navigationLabel: label,
    line: empty ? 'Nothing shared yet' : p.sharedBalance < 0 ? 'More spent than put in' : past ? 'Put in minus spent' : '',
    subline: `Shared spending ${kr(p.sharedExpenseTotal, true)}`,
    bars: p.totalTopupTotal ? [{ label: `You put in ${kr(p.meTopupTotal, true)}`, share: p.meTopupTotal / p.totalTopupTotal }, { label: `${PARTNER} put in ${kr(p.gfTopupTotal, true)}`, share: p.gfTopupTotal / p.totalTopupTotal }] : undefined,
  };
}

/** The pot you share: who put in what, what you spent together, and your part, inferred from top-ups. */
function Shared({ m }: { m: Model }) {
  const open = useDetail();
  const router = useRouter();
  const store = useStore();
  const { height } = useWindowDimensions();
  const params = useLocalSearchParams<{ cycle?: string; fromBudgets?: string; period?: string }>();
  const [per, setPer] = useState<Per>(params.period === 'all' || !m.current ? 'all' : 'cycle');
  // every cycle up to this one, swiped through like on the Cycle tab
  const cycles = useMemo(() => (m.current ? m.cycles.slice(0, m.cycles.indexOf(m.current) + 1) : []), [m]);
  const [picked, setPicked] = useState(params.cycle);
  const c: Cycle | null = cycles.find((x) => x.id === picked) ?? m.current;
  const openBudgets = (): void => {
    const cycle = per === 'cycle' ? c : m.current;
    if (cycle && params.fromBudgets === cycle.id && router.canGoBack()) router.back();
    else router.push({ pathname: '/budgets', params: { scope: 'shared', cycle: cycle?.id, ...(per === 'cycle' && c ? { fromShared: c.id } : {}) } });
  };
  const isCurrent = c?.id === m.current?.id;
  const year = m.today.slice(0, 4);
  const rows = per === 'cycle' ? m.tx.filter(m.inCycle(c)) : per === 'year' ? m.tx.filter((r) => r.occurred_on.startsWith(year)) : m.tx;
  const p = pot(m, rows);
  const cyclePages = useMemo(() => cycles.map((x) => potPage(pot(m, m.tx.filter(m.inCycle(x))), x.id, x.id === m.current?.id ? 'Left in the pot' : `${x.name} cycle`, x.id !== m.current?.id)), [m, cycles]);
  const byCat = new Map<string, number>();
  for (const r of p.spentRows) for (const x of m.portions(r, 'shared')) { const c = m.parentOf(x.category_id); if (c && x.minor) byCat.set(c.id, (byCat.get(c.id) ?? 0) + x.minor); }
  // the period's dates, for the drill-down to its purchases
  const span = per === 'cycle' && c ? { from: c.startOn, ...(c.endOnExclusive ? { until: c.endOnExclusive } : {}) } : per === 'year' ? { from: `${year}-01-01`, until: `${Number(year) + 1}-01-01` } : {};
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = cats[0]?.[1] ?? 1;
  const recent = [...p.spentRows].reverse();
  const unowned = m.t.payment_cards.filter((x) => !x.owner).length;
  const tops = [...p.topups].reverse();
  const label = per === 'cycle' ? `${c?.name ?? 'This'} cycle` : per === 'year' ? year : 'All time';
  const header = <Header overAura="shared" back title={`With ${PARTNER}`} sub={label} />;
  const empty = !p.totalTopupTotal && !p.sharedExpenseTotal;

  return (
    <Screen onRefresh={store.sync} pad={false} header={
      per === 'cycle' && cyclePages.length > 1
        ? <AuraPager key={`cycle:${cyclePages.map((x) => x.key).join(':')}`} height={Math.round(height * 0.6)} header={header} pages={cyclePages}
            navigation={{ currentIndex: Math.max(0, cycles.findIndex((x) => x.id === c?.id)), onChange: (page) => setPicked(page.key) }} />
        : <AuraPager key={per} height={Math.round(height * 0.6)} header={header} pages={[potPage(p, 'shared', 'Left in the pot', false)]} />
    }>
      <View style={{ paddingHorizontal: 16, gap: 12, paddingTop: 16 }}>
        <Seg value={per} onChange={setPer} options={[['cycle', 'Cycle'], ['year', 'Year'], ['all', 'All time']]} />
        {empty ? <Panel><Empty title={`Nothing shared ${per === 'cycle' ? (isCurrent ? 'this cycle' : `in the ${c?.name} cycle`) : per === 'year' ? `in ${year}` : 'yet'}`} sub="Top-ups and shared spending show here." /></Panel> : (
          <>
            <Panel style={{ padding: 16, gap: 10 }}>
              {[['You put in', kr(p.meTopupTotal, true)], [`${PARTNER} put in`, kr(p.gfTopupTotal, true)], ['Shared spending', kr(p.sharedExpenseTotal, true)], [`Your share (${p.myPct}%)`, kr(p.userEffectiveShare, true)]].map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T k="meta" style={{ fontSize: 14 }}>{k}</T><T k="num" style={{ fontSize: 14 }}>{v}</T></View>
              ))}
            </Panel>
            {unowned ? (
              <List>{[
                <Row key="cards" onPress={() => router.push('/cards' as never)} lead={<Disc icon="card" />} title={unowned === 1 ? 'A card has no owner' : `${unowned} cards have no owner`}
                  meta="Check who made its top-ups" end={<Icon name="chev" size={15} color={C.ink3} />} />,
              ]}</List>
            ) : null}
            <Sec right={<Btn kind="link" label={per === 'cycle' ? 'Budgets' : 'This cycle’s budgets'} onPress={openBudgets} />}>Shared spending</Sec>
            <Panel style={{ padding: 16, gap: 14 }}>{cats.length ? cats.map(([id, s]) => {
              const c = m.byId.get(id);
              return c ? (
                <Press key={id} scale={0.98} onPress={() => { tap(); router.push({ pathname: '/spending-transactions', params: { cat: id, scope: 'shared', ...span } }); }} style={{ gap: 6 }} accessibilityRole="button">
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name={c.icon} size={18} color={c.color} /><T k="strong" style={{ flex: 1 }}>{c.name}</T><T k="num">{kr(s, true)}</T></View>
                  <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: C.track }}>
                    <View style={{ width: `${(100 * s) / max}%`, backgroundColor: C.ink }} />
                  </View>
                </Press>
              ) : null;
            }) : <Empty title="No shared spending" />}
            </Panel>
            <Sec>Into the pot</Sec>
            {tops.length ? <List>{tops.slice(0, 12).map((t) => (
              <Row key={t.id} onPress={() => open(t)} lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.shared_participant === 'gf' ? C.partner : C.ink, alignItems: 'center', justifyContent: 'center' }}><Icon name="in" color={C.bg} /></View>}
                title={t.shared_participant === 'gf' ? `${PARTNER} put in` : 'You put in'} meta={shortDate(t.occurred_on)} end={<T k="num">{kr(t.amount_minor, true)}</T>} />
            ))}</List> : <Panel><Empty title={`No top-ups ${per === 'cycle' ? (isCurrent ? 'this cycle' : `in the ${c?.name} cycle`) : 'yet'}`} /></Panel>}
            <Sec right={<Btn kind="link" label="All" onPress={() => router.push({ pathname: '/spending-transactions', params: { shared: '1', ...span } })} />}>Latest shared</Sec>
            {recent.length ? <List>{recent.slice(0, 8).map((t) => <TxRow key={t.id} t={t} m={m} scope="shared" onOpen={open} />)}</List> : <Panel><Empty title="Nothing yet" /></Panel>}
          </>
        )}
      </View>
    </Screen>
  );
}

export default function SharedScreen() {
  return <Gate>{(m) => <Shared m={m} />}</Gate>;
}
