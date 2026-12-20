import { useMemo, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useStore } from '@/core/data/store';
import type { Model } from '@/core/data/model';
import { pot } from '@/core/data/pot';
import { budgetState, goneShare } from '@/core/domain/budget-state';
import { kr, shortDate } from '@/core/fmt';
import { PARTNER } from '@/core/partner';
import { AuraPager } from '@/ui/aura/AuraPager';
import { budgetColor, C, F } from '@/ui/kit/theme';
import { Btn, Disc, Empty, Header, Icon, List, Meter, NavRow, Panel, Press, Row, Screen, Sec, SettingsButton, StatePill, T, tap } from '@/ui/kit/ui';
import { Gate, SyncLine, TxRow, useDetail } from '@/ui/kit/money';
import { auraPages, saveLine, toSave } from './auraPages';

function Home({ m }: { m: Model }) {
  const open = useDetail();
  const router = useRouter();
  const store = useStore();
  const { height } = useWindowDimensions();
  const { pages, currentIndex } = useMemo(() => auraPages(m), [m]);
  const pagerKey = pages.map((page) => page.key).join(':');
  const [cycleSelection, setCycleSelection] = useState<{ pagerKey: string; selectedId: string }>();
  const selectedId = cycleSelection?.pagerKey === pagerKey ? cycleSelection.selectedId : undefined;
  const c = m.cycles.find((cycle) => cycle.id === selectedId) ?? m.current;
  const b = m.budgetsOf(c);
  const previous = m.prevOf(c);
  const change = previous ? b.allMine - m.budgetsOf(previous).allMine : 0;
  const comparison = previous ? change ? `, ${kr(Math.abs(change), true)} ${change > 0 ? 'more' : 'less'} than ${previous.name}` : `, the same as ${previous.name}` : '';
  const share = goneShare(m, c);
  const needs = b.list.filter((x) => x.left < 0 || budgetState(x.spent, x.amount, share) === 'ahead');
  const p = pot(m, b.rows);
  const latest = (c ? b.rows : m.tx).slice(-5).reverse();
  const history = (): void => {
    if (!c) return router.push('/activity');
    router.push({ pathname: '/spending-transactions', params: { cycle: c.id, from: c.startOn, ...(c.endOnExclusive ? { until: c.endOnExclusive } : {}) } });
  };
  const header = <Header overAura title={m.current ? 'Cycle' : 'Cashflow'} right={<SettingsButton />}
    sub={c && c === m.current && c.real && b.salary ? `${shortDate(c.startOn)} – ${shortDate(c.endInclusive)}` : undefined} />;

  return (
    <Screen onRefresh={store.sync} pad={false} header={pages.length ? <AuraPager key={pagerKey} pages={pages} height={Math.round(height * 0.56)} header={header}
      navigation={{ currentIndex, onChange: (page) => setCycleSelection({ pagerKey, selectedId: page.key }) }} /> : header}>
      <View style={{ paddingHorizontal: 16, gap: 12, paddingTop: 16 }}>
        {!m.hasSalary && !m.tx.length ? (
          <Panel><Empty title="No salary yet" sub="Your first cycle starts when it arrives." /></Panel>
        ) : null}
        <List>{[
          m.tx.length ? <NavRow key="w" href={c ? `/where?cycle=${c.id}` : '/where'} icon="where" name="Spending breakdown" sub={c ? `${kr(b.allMine, true)} spent${comparison}` : 'Categories and spending map'} /> : null,
          <NavRow key="t" href="/trips" icon="plane" name="Trips" sub={m.tripOf({ occurred_on: m.today })?.name ?? 'Travel dates and purchases'} />,
          c?.real && b.salary ? <NavRow key="s" href={`/budgets-plan?cycle=${c.id}`} icon="sack" name="Savings" sub={saveLine(toSave(m, c, b))} /> : null,
          <Row key="b" lead={<Disc icon="budgets" />} title={b.list.length ? 'Budgets' : 'Set your budgets'}
            meta={b.list.length ? `${b.list.length} categories, ${kr(Math.abs(b.left), true)} ${b.left < 0 ? 'over' : 'left'}` : 'Set a budget per category'}
            end={<Icon name="chev" size={16} color={C.ink3} strong />}
            onPress={() => router.push({ pathname: '/budgets', params: c ? { cycle: c.id } : {} })} />,
        ].filter(Boolean)}</List>
        <SyncLine />

        {needs.length ? (
          <>
            <Sec>Needs a look</Sec>
            <List>{needs.map((x) => (
              <Row key={x.id} onPress={() => router.push({ pathname: '/budget-detail', params: { cat: x.id, cycle: c?.id } })} lead={<Disc icon={x.cat?.icon} color={budgetColor(x.cat)} />}
                title={<View><T k="strong">{x.cat?.name}</T><Meter spent={x.spent} amount={x.amount} share={share} color={budgetColor(x.cat)} /></View>}
                meta={`${kr(x.spent, true)} of ${kr(x.amount, true)}`}
                end={<StatePill left={x.left} st={budgetState(x.spent, x.amount, share)} />} />
            ))}</List>
          </>
        ) : null}

        <Sec>With {PARTNER}</Sec>
        {p.totalTopupTotal || p.sharedExpenseTotal ? (
          <Press scale={0.98} onPress={() => { tap(); router.push({ pathname: '/shared', params: c ? { cycle: c.id } : {} }); }} accessibilityRole="button">
            <Panel style={{ padding: 16, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}><Text style={{ fontFamily: F.num, fontSize: 40, color: C.ink }}>{kr(p.sharedBalance, true)}</Text><T k="meta">left in the pot</T></View>
              {[['You put in', p.meTopupTotal], [`${PARTNER} put in`, p.gfTopupTotal], ['Shared spending', p.sharedExpenseTotal], ['Your share', p.userEffectiveShare]].map(([k, v]) => (
                <View key={k as string} style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T k="meta" style={{ fontSize: 14 }}>{k}</T><T k="num" style={{ fontSize: 14 }}>{kr(v as number, true)}</T></View>
              ))}
            </Panel>
          </Press>
        ) : <Panel><Empty title="Nothing in the pot this cycle" /></Panel>}

        <Sec right={latest.length ? <Btn kind="link" label="All" onPress={history} /> : undefined}>Latest</Sec>
        {latest.length ? <List>{latest.map((t) => <TxRow key={t.id} t={t} m={m} onOpen={open} />)}</List> : <Panel><Empty title="No transactions yet" sub="They arrive from your bank." /></Panel>}
      </View>
    </Screen>
  );
}

export default function CycleScreen() {
  return <Gate>{(m) => <Home m={m} />}</Gate>;
}
