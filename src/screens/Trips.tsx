import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Model } from '@/core/data/model';
import { backHome, bookedFor, earlyTripFor, findStays, isDomestic, tripName, type Stay, type TripRow } from '@/core/domain/trips';
import { addDays, daysBetween, kr, shortDate } from '@/core/fmt';
import { C } from '@/ui/kit/theme';
import { Btn, Disc, Empty, Header, Icon, IconBtn, List, Panel, Row, Screen, Sec, T } from '@/ui/kit/ui';
import { DayList, Gate, SheetHero, TxRow, useDetail } from '@/ui/kit/money';
import { DeleteAsk, FormErr } from '@/ui/kit/forms';
import { Bar, breakdownOf, costFor, dates, daysOf, FlagDisc, openTrip, placesOf, routeOf, rowsOf, totalOf, TripForm, TripNow, useTrips } from './TripsKit';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function TripLine({ m, trip }: { m: Model; trip: TripRow }) {
  const router = useRouter();
  const rows = rowsOf(m, trip);
  const total = totalOf(m, rows);
  const { fontScale } = useWindowDimensions();
  const when = dates(trip.start_on, trip.end_on);
  const ahead = trip.start_on > m.today;
  const { route, countries } = placesOf(m, trip, rows);
  return (
    <Row stackEnd={fontScale > 1.35} onPress={() => openTrip(trip.id, router)} accessibilityLabel={`${trip.name}, ${route}, ${when}, ${kr(total, true)}`}
      lead={<FlagDisc iso={countries} />} title={trip.name}
      meta={<View><T k="meta" numberOfLines={fontScale > 1.35 ? undefined : 2}>{route === trip.name ? '' : `${route} · `}{when}</T><Bar parts={breakdownOf(m, rows)} /></View>}
      end={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{ahead && !rows.length ? <T k="meta">Upcoming</T> : <T k="num">{kr(total, true)}</T>}<Icon name="chev" size={16} color={C.ink3} strong /></View>} />
  );
}

const notTripKey = (p: Stay): string => `cashflow:not-a-trip:${p.countries[0] ?? ''}:${p.start_on}`;

/** Stays abroad no trip covers yet, named as Add will save them. Not a trip hides one on this phone. */
function Found({ m, found }: { m: Model; found: Stay[] }) {
  const trips = useTrips();
  const [hidden, setHidden] = useState<Set<string> | null>(null);
  const [pick, setPick] = useState<Stay | null>(null);
  const [err, setErr] = useState<{ key: string; msg: string } | null>(null);
  const { fontScale } = useWindowDimensions();
  const keys = found.map(notTripKey).join('|');
  useEffect(() => {
    if (!keys) return;
    AsyncStorage.multiGet(keys.split('|')).then((kv) => setHidden(new Set(kv.filter(([, v]) => v).map(([k]) => k))), () => setHidden(new Set()));
  }, [keys]);
  const shown = hidden ? found.filter((p) => !hidden.has(notTripKey(p))) : [];
  if (!shown.length) return null;
  const hide = (key: string): void => {
    setHidden((h) => new Set([...(h ?? []), key]));
    AsyncStorage.setItem(key, '1').catch(() => undefined);
  };
  // No known country: the form asks where.
  const add = async (p: Stay, key: string): Promise<void> => {
    if (!p.countries[0]) { setPick(p); return; }
    const e = await trips.place(m, { name: tripName(p.legs), country_iso: p.countries[0], start_on: p.start_on, end_on: p.end_on }, p.booked);
    setErr(e ? { key, msg: e } : null);
  };
  return (
    <>
      <Sec>Trips found abroad</Sec>
      <List>{shown.map((p) => {
        const key = notTripKey(p);
        return (
          <View key={key}>
            <Row lead={<FlagDisc iso={p.countries} />} title={tripName(p.legs)}
              meta={<T k="meta" numberOfLines={3}>{p.legs.length ? `${routeOf(p.legs)} · ` : ''}{dates(p.start_on, p.end_on)} · {plural(p.count, 'purchase', 'purchases')} · {kr(p.minor, true)}{p.booked.length ? ` · ${p.booked.length} booked before` : ''}</T>} />
            <View style={{ flexDirection: fontScale > 1.35 ? 'column' : 'row', gap: 10, paddingLeft: fontScale > 1.35 ? 14 : 66, paddingRight: 14, paddingBottom: 12 }}>
              <View style={fontScale > 1.35 ? undefined : { flex: 1 }}><Btn kind="link" label="Not a trip" disabled={trips.busy} onPress={() => hide(key)} /></View>
              <View style={fontScale > 1.35 ? undefined : { flex: 1 }}><Btn kind="ghost" label="Add" disabled={trips.busy} onPress={() => void add(p, key)} /></View>
            </View>
            {err?.key === key ? <View style={{ paddingLeft: 66, paddingRight: 14, paddingBottom: 12 }}><FormErr err={err.msg} /></View> : null}
          </View>
        );
      })}</List>
      {pick ? <TripForm m={m} init={{ name: tripName(pick.legs), country_iso: null, start_on: pick.start_on, end_on: pick.end_on }} link={pick.booked} onClose={() => setPick(null)} /> : null}
    </>
  );
}

function Trips({ m }: { m: Model }) {
  const params = useLocalSearchParams<{ new?: string }>();
  const [form, setForm] = useState(params.new === '1');
  const now = m.tripOf({ occurred_on: m.today });
  const list = useMemo(() => m.t.trips.filter((x) => x.id !== now?.id).sort((a, b) =>
    a.start_on > m.today && b.start_on > m.today ? a.start_on.localeCompare(b.start_on) : b.start_on.localeCompare(a.start_on)), [m.t.trips, m.today, now]);
  const found = useMemo(() => findStays(m.tx, m.places, m.t.trips, m.today, costFor(m), m.cats), [m]);
  return (
    <Screen header={<Header back title="Trips" right={<IconBtn name="add" label="Add trip" onPress={() => setForm(true)} />} />}>
      <TripNow m={m} />
      {list.length ? <List>{list.map((x) => <TripLine key={x.id} m={m} trip={x} />)}</List>
        : !now ? <Panel><Empty title="No trips yet" /><View style={{ padding: 12 }}><Btn kind="ghost" icon="add" label="Add trip" onPress={() => setForm(true)} /></View></Panel> : null}
      <Found m={m} found={found} />
      {form ? <TripForm m={m} onClose={() => setForm(false)} /> : null}
    </Screen>
  );
}

/** Each day's spending through the trip, the dearest day lit. */
function Daily({ m, rows, from, days }: { m: Model; rows: readonly Model['tx'][number][]; from: string; days: number }) {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.occurred_on, (by.get(r.occurred_on) ?? 0) + m.mine(r));
  const xs = Array.from({ length: days }, (_, i) => by.get(addDays(from, i)) ?? 0);
  const top = Math.max(...xs);
  const peak = xs.indexOf(top);
  if (days < 2 || !top) return null;
  return (
    <Panel style={{ padding: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 72, gap: days > 20 ? 1 : 3 }} accessibilityLabel={`Most on ${shortDate(addDays(from, peak))}, ${kr(top, true)}`}>
        {xs.map((v, i) => <View key={i} style={{ flex: 1, height: v ? `${Math.max(6, (100 * v) / top)}%` : 2, borderRadius: 3, backgroundColor: i === peak ? C.ink : v ? C.ink3 : C.track }} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T k="meta">{shortDate(from)}</T><T k="meta">{shortDate(addDays(from, days - 1))}</T></View>
      <T k="note">Most on {shortDate(addDays(from, peak))}, {kr(top, true)}</T>
    </Panel>
  );
}

function TripDetail({ m, id }: { m: Model; id: string }) {
  const router = useRouter();
  const open = useDetail();
  const trips = useTrips();
  const [edit, setEdit] = useState(false);
  const [ask, setAsk] = useState(false);
  const trip = m.t.trips.find((x) => x.id === id);
  if (!trip) return <Screen header={<Header back title="Trip" />}><Panel><Empty title="This trip isn’t here" sub="It may have been deleted." /></Panel></Screen>;
  const rows = rowsOf(m, trip);
  const total = totalOf(m, rows);
  const parts = breakdownOf(m, rows);
  const days = daysOf(m, trip);
  const ahead = daysBetween(m.today, trip.start_on);
  const ongoing = !trip.end_on && ahead <= 0;
  const elapsed = Math.min(days, Math.max(0, 1 - ahead));
  const early = rows.filter((r) => r.occurred_on < trip.start_on);
  const purchases = rows.filter((r) => r.occurred_on >= trip.start_on);
  const during = purchases.filter((r) => r.occurred_on <= (trip.end_on ?? m.today));
  const avg = Math.round(totalOf(m, during) / Math.max(1, elapsed));
  const timing = ahead > 0 ? (ahead === 1 ? 'Tomorrow' : `In ${ahead} days`) : !total ? 'Nothing spent yet'
    : `${ongoing || elapsed < days ? `Day ${elapsed}` : plural(days, 'day', 'days')}${avg ? ` · ${kr(avg, true)} a day` : ''}`;
  const line = rows.some(m.sharedSome) ? `Your share · ${timing}` : timing;
  const { route } = placesOf(m, trip, rows);
  const suggestions = new Set(bookedFor(trip, m.tx, m.places, costFor(m), m.cats, m.t.trips));
  const booked = m.tx.filter((r) => suggestions.has(r.id)).reverse();
  const matches = booked.filter((r) => earlyTripFor(r, m.t.trips, m.places, m.cats)?.id === trip.id);
  const other = booked.filter((r) => !matches.includes(r));
  const endOn = rows.filter((r) => r.occurred_on >= trip.start_on).at(-1)?.occurred_on ?? m.today;
  // the day of the last purchase abroad, once purchases at home follow it
  const home = backHome(trip, m.tx, m.places, m.today, m.cats);
  const end = home ?? endOn;
  const review = (items: typeof booked): React.JSX.Element => (
    <List>{items.map((r) => (
      <View key={r.id}>
        <TxRow t={r} m={m} onOpen={open} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 12 }}>
          <T k="meta">{shortDate(r.occurred_on)}</T>
          <Btn kind="ghost" icon="add" label="Add to trip" accessibilityLabel={`Add ${r.name} to ${trip.name}`} disabled={trips.busy} onPress={() => void trips.link(r.id, trip.id, `Added to ${trip.name}`).then(trips.say)} />
        </View>
      </View>
    ))}</List>
  );
  const remove = async (): Promise<void> => { const e = await trips.remove(trip.id); if (e) trips.say(e); else router.back(); };
  return (
    <Screen header={<Header back wrapTitle title={trip.name} sub={`${route} · ${dates(trip.start_on, trip.end_on)}`} />}>
      {ahead > 0 && !rows.length ? <SheetHero amount={line} /> : <SheetHero amount={kr(total, true)} line={line} />}
      <Bar parts={parts} height={8} />
      <Daily m={m} rows={during} from={trip.start_on} days={elapsed} />
      {parts.length ? (
        <List>{parts.map((p) => (
          <Row key={p.id} lead={<Disc icon={p.icon} color={p.color} />} title={p.name}
            meta={`${Math.round((100 * p.minor) / Math.max(1, total))}%`} end={<T k="num">{kr(p.minor, true)}</T>} />
        ))}</List>
      ) : null}
      {purchases.length || (!early.length && !booked.length) ? <Sec>Purchases</Sec> : null}
      {purchases.length ? <DayList rows={[...purchases].reverse()} m={m} onOpen={open} />
        : booked.length || early.length ? null
        : <Panel><Empty title="No purchases yet" sub={isDomestic(trip) ? 'Shops more than 30 km from Aarhus, from the start date, show up here.' : 'Purchases outside Denmark from the start date show up here.'} /></Panel>}
      {early.length ? (
        <>
          <Sec right={<T k="num">{kr(totalOf(m, early))}</T>}>Before the trip</Sec>
          <DayList rows={[...early].reverse()} m={m} onOpen={open} />
        </>
      ) : null}
      {booked.length ? (
        <>
          <Sec>{matches.length ? 'Review early purchases' : 'Possible bookings'}</Sec>
          <T k="note">Add purchases to the total without changing your dates.</T>
          {matches.length ? review(matches) : null}
          {matches.length && other.length ? <Sec>Other possible bookings</Sec> : null}
          {other.length ? review(other) : null}
        </>
      ) : null}
      <Sec>Trip</Sec>
      <List>{[
        <Row key="e" lead={<Disc icon="edit" />} title="Edit trip" meta="Name, where, dates" onPress={() => setEdit(true)} />,
        ongoing ? <Row key="x" disabled={trips.busy} lead={<Disc icon="check" />} title="End trip" meta={`Ends on ${shortDate(end)}`}
          onPress={() => void trips.edit(trip.id, { end_on: end < trip.start_on ? trip.start_on : end }, 'Trip ended').then(trips.say)} /> : null,
        <Row key="d" lead={<Disc icon="trash" color={C.over} />} title={<T k="strong" style={{ color: C.over }}>Delete trip…</T>} onPress={() => setAsk(true)} />,
      ]}</List>
      {ask ? <DeleteAsk what={trip.name} busy={trips.busy} onYes={() => void remove()} onNo={() => setAsk(false)} /> : null}
      {ask ? <T k="note">The purchases stay. They go back to their own categories.</T> : null}
      {edit ? <TripForm m={m} trip={trip} onClose={() => setEdit(false)} /> : null}
    </Screen>
  );
}

export default function TripsScreen() { return <Gate>{(m) => <Trips m={m} />}</Gate>; }

export function TripScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <Gate>{(m) => <TripDetail m={m} id={id ?? ''} />}</Gate>;
}
