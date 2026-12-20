import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useStore } from '@/core/data/store';
import type { Model } from '@/core/data/model';
import { pot } from '@/core/data/pot';
import { canonicalId, peopleSeen } from '@/core/domain/people';
import { kr, shortDate } from '@/core/fmt';
import { PARTNER } from '@/core/partner';
import { SharedRing } from '@/ui/aura/SharedRing';
import { C, F } from '@/ui/kit/theme';
import { Btn, Empty, Header, Icon, List, Panel, Press, Row, Screen, Sec, Sheet, T, tap } from '@/ui/kit/ui';
import { Gate, TxRow, useDetail } from '@/ui/kit/money';
import type { Debt } from '@/core/domain/debts';
import { DebtForm, DebtList, DebtSheet, DebtSuggestions, peopleOf } from './Debts';
import { PersonSheet } from './Categories';
import type { TransferPersonRow } from '@/core/data/types';


const Initial = ({ name }: { name: string }) => (
  <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: F.strong, color: C.ink, fontSize: 16 }}>{name.trim()[0]?.toUpperCase()}</Text></View>
);

function People({ m }: { m: Model }) {
  const store = useStore();
  const open = useDetail();
  const router = useRouter();
  const params = useLocalSearchParams<{ new?: string; person?: string; debt?: string }>();
  const [edit, setEdit] = useState<string | null>(!params.new && !params.debt ? params.person ?? null : null);
  const [person, setPerson] = useState<TransferPersonRow | 'new' | null>(params.new === 'person' ? 'new' : null);
  const [debt, setDebt] = useState<Debt | null>(() => params.new ? null : m.debts.find((d) => d.id === params.debt) ?? null);
  const [newDebt, setNewDebt] = useState<string | null | undefined>(params.new === 'debt' ? null : undefined);
  const people = useMemo(() => peopleOf(m), [m]);
  const balances = useMemo(() => peopleSeen(people, m.tx.map((t) => ({ ...t, counterparty_person_id: t.counterparty_person_id ?? null }))), [people, m.tx]);
  const p = pot(m, m.tx.filter(m.inCycle(m.current)));
  // Names only: a person owes or is owed only through a debt the owner made.
  const list = balances.filter((b) => b.kind === 'settle_up' || b.kind === 'family').sort((a, b) => (b.lastOn ?? '').localeCompare(a.lastOn ?? ''));
  const recent = (id: string) => [...m.tx].reverse().filter((t) => t.counterparty_person_id && canonicalId(people, t.counterparty_person_id) === id).slice(0, 6);

  const editing = edit ? list.find((b) => b.person_id === edit) : undefined;

  return (
    <Screen onRefresh={store.sync} header={<Header back wrapTitle title="People & debts" />}>
      <Press scale={0.98} onPress={() => { tap(); router.push('/shared' as never); }} accessibilityRole="button" accessibilityLabel={`With ${PARTNER}, ${kr(p.sharedBalance, true)} left in the pot`}>
        <Panel style={{ padding: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 40, height: 40 }}><View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}><Icon name="shared" /></View><View style={{ position: 'absolute', left: -5, top: -5 }}><SharedRing size={50} /></View></View>
            <View style={{ flex: 1 }}><T k="strong">With {PARTNER}</T><T k="meta">left in the pot</T></View>
            <Text style={{ fontFamily: F.num, fontSize: 30, color: C.ink, maxWidth: '50%' }} numberOfLines={1} adjustsFontSizeToFit>{kr(p.sharedBalance, true)}</Text>
          </View>
        </Panel>
      </Press>

      <DebtSuggestions m={m} />

      <Sec right={<Btn kind="link" label="New debt" onPress={() => setNewDebt(null)} />}>Debts</Sec>
      {m.debts.length ? <DebtList m={m} onOpen={setDebt} /> : <Panel><Empty title="No debts" sub="Money you lent or borrowed." /></Panel>}

      <Sec right={<Btn kind="link" label="Add person" onPress={() => setPerson('new')} />}>People</Sec>
      {list.length ? <List>{list.map((b) => (
        <Row key={b.person_id} onPress={() => setEdit(b.person_id)} lead={<Initial name={b.name} />} title={b.name} meta={b.lastOn ? `Last transfer ${shortDate(b.lastOn)}` : 'No transfers yet'} end={<Icon name="chev" size={15} color={C.ink3} />} />
      ))}</List> : <Panel><Empty title="Nobody yet" sub="People you send money to. Their transfers count as moved money." /></Panel>}

      {editing ? (
        <Sheet open onClose={() => setEdit(null)} title={editing.name}>
          <DebtList m={m} personId={editing.person_id} onOpen={(d) => { setEdit(null); setDebt(d); }} />
          <Btn kind="ghost" icon="add" label={`New debt with ${editing.name}`} onPress={() => { const id = editing.person_id; setEdit(null); setNewDebt(id); }} />
          {recent(editing.person_id).length ? (
            <>
              <Sec>Latest</Sec>
              <List>{recent(editing.person_id).map((t) => <TxRow key={t.id} t={t} m={m} onOpen={(x) => { setEdit(null); open(x); }} />)}</List>
            </>
          ) : null}
          <Btn kind="link" label="Change name or delete" onPress={() => { const row = m.t.transfer_people.find((x) => x.id === editing.person_id); setEdit(null); if (row) setPerson(row); }} />
        </Sheet>
      ) : null}
      {person ? <PersonSheet key={person === 'new' ? 'new' : person.id} p={person === 'new' ? null : person} onClose={() => setPerson(null)} /> : null}
      {debt ? <DebtSheet m={m} debt={debt} onClose={() => setDebt(null)} /> : null}
      {newDebt !== undefined ? <DebtForm m={m} personId={newDebt ?? undefined} onClose={() => setNewDebt(undefined)} /> : null}
    </Screen>
  );
}

export default function PeopleScreen() {
  return <Gate>{(m) => <People m={m} />}</Gate>;
}
