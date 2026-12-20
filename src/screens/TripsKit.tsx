import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import { supabase } from '@/lib/supabase';
import { useStore, write } from '@/core/data/store';
import type { Model } from '@/core/data/model';
import { abroadNow, backHome, countryName, earlyTripFor, flag, HOME, tripName, type Leg, type TripRow, type TripTx } from '@/core/domain/trips';
import { daysBetween, kr, parseYmd, shortDate, todayYmd, ymd } from '@/core/fmt';
import { budgetColor, C, F } from '@/ui/kit/theme';
import { Btn, Disc, Field, Icon, List, NavRow, Panel, Press, Row, Sheet, T, tap, useToast } from '@/ui/kit/ui';
import { FormErr, Toggle } from '@/ui/kit/forms';

type Tx = Model['tx'][number];
type Input = { name: string; country_iso: string | null; start_on: string; end_on: string | null };

/** A trip's purchases: the rows applyTrips tagged with its id. */
export const rowsOf = (m: Model, trip: TripRow): Tx[] => m.tx.filter((r) => r.trip_id === trip.id);
/** What the trip cost you: your part of each purchase. */
export const totalOf = (m: Model, rows: readonly Tx[]): number => rows.reduce((a, r) => a + m.mine(r), 0);
/** Days the trip lasts, counting both ends; an open trip runs to today. */
export const daysOf = (m: Model, trip: TripRow): number => Math.max(1, daysBetween(trip.start_on, trip.end_on ?? m.today) + 1);
export const openTrip = (id: string, router: ReturnType<typeof useRouter>): void => { tap(); router.push(`/trip?id=${encodeURIComponent(id)}` as never); };

const dayNum = (s: string): string => String(parseYmd(s).getDate());
/** "12–19 Mar", "28 Feb – 3 Mar", "Since 3 Aug". */
export function dates(a: string, b: string | null): string {
  if (!b) return `${a > todayYmd() ? 'From' : 'Since'} ${shortDate(a)}`;
  if (a === b) return shortDate(a);
  const end = shortDate(b);
  // the short form only when the month is the same and the locale puts the day first
  return a.slice(0, 7) === b.slice(0, 7) && end.startsWith(dayNum(b)) ? `${dayNum(a)}–${end}` : `${shortDate(a)} – ${end}`;
}

/** What a row cost you, in the engine's terms. */
export const costFor = (m: Model) => (t: TripTx): number => m.mine(t as Tx);

const top = (xs: readonly [string, number][]): string | null => {
  const n = new Map<string, number>();
  for (const [k, v] of xs) n.set(k, (n.get(k) ?? 0) + v);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
/** Legs of rows already on a trip, built like findStays builds a stay's: each day is where most was spent abroad. */
export function legsOf(m: Model, rows: readonly Tx[]): Leg[] {
  const at = rows.flatMap((r) => { const p = m.placeOf(r); return p?.country_iso && p.country_iso !== HOME && !p.online ? [{ on: r.occurred_on, p, c: Math.max(m.mine(r), 1) }] : []; })
    .sort((a, b) => a.on.localeCompare(b.on));
  const legs: Leg[] = [];
  for (const on of new Set(at.map((x) => x.on))) {
    const day = at.filter((x) => x.on === on);
    const country = top(day.map((x) => [x.p.country_iso as string, x.c]));
    if (!country) continue;
    const city = top(day.flatMap((x) => (x.p.country_iso === country && x.p.city ? [[x.p.city, x.c] as [string, number]] : [])));
    const last = legs.at(-1);
    if (last && last.country === country && (!city || !last.city || last.city === city)) { last.to = on; last.city ??= city; }
    else legs.push({ country, city, from: on, to: on });
  }
  return legs;
}
/** "Milan → Alassio → Monaco": each place once, in the order you got there. */
export const routeOf = (legs: readonly Leg[]): string => [...new Set(legs.map((l) => l.city ?? countryName(l.country)))].join(' → ');
/** The countries in the order you got there. */
export const countriesOf = (legs: readonly Leg[]): string[] => [...new Set(legs.map((l) => l.country))];
/** A saved trip's route and flags: from its purchases abroad, else the country it was saved with. */
export function placesOf(m: Model, trip: TripRow, rows: readonly Tx[]): { route: string; countries: string[] } {
  const legs = legsOf(m, rows.filter((r) => r.occurred_on >= trip.start_on));
  if (legs.length) return { route: routeOf(legs), countries: countriesOf(legs) };
  const home = !trip.country_iso || trip.country_iso === HOME;
  return { route: home ? 'Inside Denmark' : countryName(trip.country_iso), countries: home ? [] : [trip.country_iso as string] };
}

export type Part = { id: string; name: string; icon: string; color: string; minor: number };
/** Where the trip's money went, by Travel child (Stay, Food...); everything else is Other, last. */
export function breakdownOf(m: Model, rows: readonly Tx[]): Part[] {
  const travel = m.cats.find((c) => !c.parent_id && /^travel$/i.test(c.name));
  const sums = new Map<string, number>();
  for (const r of rows) for (const p of m.portions(r)) {
    if (!p.minor) continue;
    const c = p.category_id ? m.byId.get(p.category_id) : undefined;
    const k = c && travel && (c.parent_id === travel.id || c.id === travel.id) ? c.id : 'other';
    sums.set(k, (sums.get(k) ?? 0) + p.minor);
  }
  return [...sums].map(([id, minor]) => {
    const c = id === 'other' ? undefined : m.byId.get(id);
    return { id, name: c?.name ?? 'Other', icon: c?.icon ?? 'other', color: c ? budgetColor(c) : C.ink3, minor };
  }).sort((a, b) => (a.id === 'other' ? 1 : b.id === 'other' ? -1 : b.minor - a.minor));
}

/** One slim bar split by where the money went. */
export function Bar({ parts, height = 6 }: { parts: readonly Part[]; height?: number }) {
  if (!parts.some((p) => p.minor > 0)) return null;
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', gap: 2, marginTop: 6 }}
      accessibilityLabel={parts.map((p) => `${p.name} ${kr(p.minor, true)}`).join(', ')}>
      {parts.map((p) => <View key={p.id} style={{ flex: p.minor, backgroundColor: p.color }} />)}
    </View>
  );
}

/** The country's flag in a disc (up to three when a trip crossed borders); a trip inside Denmark wears Denmark's, an unknown country a plane. */
export const FlagDisc = ({ iso }: { iso: string | null | readonly string[] }) => {
  const isos = typeof iso === 'string' || iso === null ? [iso ?? HOME] : iso.slice(0, 3);
  if (!isos.length) return <Disc icon="plane" />;
  return (
    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', columnGap: 1 }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {isos.map((x) => <Text key={x} allowFontScaling={false} style={{ fontSize: isos.length > 1 ? 12 : 20, lineHeight: isos.length > 1 ? 15 : undefined }}>{flag(x)}</Text>)}
    </View>
  );
};

/** The first trip whose days meet start..end (no end: still running). */
export const overlapOf = (m: Model, start: string, end: string | null, except?: string): TripRow | undefined =>
  m.t.trips.find((x) => x.id !== except && x.start_on <= (end ?? '9999-12-31') && start <= (x.end_on ?? '9999-12-31'));

/** Trip writes. Each returns the error to show, or null once saved and reloaded. */
export function useTrips() {
  const store = useStore();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  type Res = { error: { message: string; code?: string } | null };
  const run = async (msg: string, q: () => PromiseLike<Res>, link: readonly string[] = []): Promise<string | null> => {
    setBusy(true);
    try { await write(store, link.length ? ['trips', 'transactions'] : ['trips'], q); toast(msg); return null; } catch (e) { return e instanceof Error ? e.message : 'Not saved.'; } finally { setBusy(false); }
  };
  /** Count these purchases (bookings made before the trip) in trip `id`. */
  const tie = async (id: string, link: readonly string[]): Promise<Res> => (link.length ? supabase.from('transactions').update({ trip_id: id }).in('id', [...link]) : { error: null });
  const say = (err: string | null): void => { if (err) toast(err, undefined, 'error'); };
  const add = (x: Input, link: readonly string[] = []): Promise<string | null> => (store.userId ? run('Trip saved', async () => {
    const r = await supabase.from('trips').insert({ user_id: store.userId, ...x }).select('id').single();
    return r.error ? r : tie((r.data as { id: string }).id, link);
  }, link) : Promise.resolve('Your session ended. Sign in again.'));
  const edit = (id: string, patch: Partial<Input>, msg = 'Saved', link: readonly string[] = []): Promise<string | null> => run(msg, async () => {
    const r = await supabase.from('trips').update(patch).eq('id', id);
    return r.error ? r : tie(id, link);
  }, link);
  return {
    busy, say, add, edit,
    /** Count a purchase in a trip, or take it out again (id null). */
    link: (txId: string, tripId: string | null, msg: string): Promise<string | null> => run(msg, () => supabase.from('transactions').update(tripId ? { trip_id: tripId, trip_exclude: false } : { trip_id: null, trip_exclude: true, trip_include: false }).eq('id', txId), [txId]),
    /** A found trip: new, or merged into the trip it overlaps in the same country; another country's trip blocks it. `link`: its bookings. */
    place: (m: Model, x: Input, link: readonly string[] = []): Promise<string | null> => {
      const o = overlapOf(m, x.start_on, x.end_on);
      if (!o) return add(x, link);
      if ((o.country_iso ?? HOME) !== (x.country_iso ?? HOME)) return Promise.resolve(`Overlaps ${o.name}, ${dates(o.start_on, o.end_on)}. Change that trip’s dates first.`);
      const end = o.end_on === null || x.end_on === null ? null : o.end_on > x.end_on ? o.end_on : x.end_on;
      return edit(o.id, { start_on: o.start_on < x.start_on ? o.start_on : x.start_on, end_on: end }, `Added to ${o.name}`, link);
    },
    remove: (id: string): Promise<string | null> => run('Trip deleted', () => supabase.from('trips').delete().eq('id', id)),
  };
}

/** "Back home?": end the trip on the day of its last purchase abroad. */
export function BackHome({ m, trip }: { m: Model; trip: TripRow }) {
  const trips = useTrips();
  const day = backHome(trip, m.tx, m.places, m.today, m.cats);
  if (!day) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <T k="strong">Back home?</T>
      <Btn kind="ghost" label={`End the trip on ${shortDate(day)}`} busy={trips.busy} onPress={() => void trips.edit(trip.id, { end_on: day }, 'Trip ended').then(trips.say)} />
    </View>
  );
}

const sinceWords = (since: string, today: string): string => {
  const d = daysBetween(since, today);
  return d === 0 ? 'today' : d === 1 ? 'since yesterday' : `since ${shortDate(since)}`;
};

export function TripNow({ m, activity = false }: { m: Model; activity?: boolean }): React.JSX.Element | null {
  const router = useRouter();
  const [draft, setDraft] = useState<Input | null>(null);
  const now = m.tripOf({ occurred_on: m.today });
  const away = now ? null : abroadNow(m.tx, m.places, m.t.trips, m.today, m.cats);
  const key = away ? `cashflow:trip-not-now:${away.country}` : null;
  // per country: missing while reading storage, then whether Not now was tapped in the last 14 days
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!key || key in dismissed) return;
    AsyncStorage.getItem(key).then((v) => setDismissed((s) => ({ ...s, [key]: Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && daysBetween(v, m.today) < 14) })), () => setDismissed((s) => ({ ...s, [key]: false })));
  }, [key, dismissed, m.today]);

  if (now) {
    const rows = rowsOf(m, now);
    const total = totalOf(m, rows);
    const day = daysBetween(now.start_on, m.today) + 1;
    const { route, countries } = placesOf(m, now, rows);
    return (
      <Press scale={0.98} onPress={() => openTrip(now.id, router)} accessibilityRole="button" accessibilityLabel={`${now.name}, day ${day}, ${kr(total, true)} so far`}>
        <Panel style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <FlagDisc iso={countries} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T k="strong" numberOfLines={1}>{now.name}</T>
              <T k="meta" numberOfLines={1}>Day {day}{rows.length ? ` · ${route}` : ', nothing spent yet'}</T>
            </View>
            <Text style={{ fontFamily: F.num, fontSize: 30, color: C.ink }} numberOfLines={1}>{kr(total, true)}</Text>
          </View>
          <BackHome m={m} trip={now} />
        </Panel>
      </Press>
    );
  }
  const shortcut = activity ? <Panel><NavRow href="/trips" name="Trips" icon="plane" sub="Travel dates and bookings" /></Panel> : null;
  if (!away) {
    if (!activity) return null;
    const upcoming = m.t.trips.filter((x) => x.start_on > m.today).sort((a, b) => a.start_on.localeCompare(b.start_on));
    if (!upcoming.length) return shortcut;
    const counts = new Map<string, number>();
    for (const r of m.tx) {
      const match = earlyTripFor(r, m.t.trips, m.places, m.cats);
      if (match && match.start_on > m.today && m.mine(r) > 0) counts.set(match.id, (counts.get(match.id) ?? 0) + 1);
    }
    const next = upcoming.find((x) => counts.has(x.id)) ?? upcoming[0];
    if (!next) return shortcut;
    const count = counts.get(next.id);
    return (
      <Panel>
        <Row lead={<FlagDisc iso={next.country_iso} />} title={`Trips · ${next.name}`}
          meta={<T k="meta">{dates(next.start_on, next.end_on)}{count ? ` · Review ${count} ${count === 1 ? 'purchase' : 'purchases'}` : ''}</T>}
          end={<Icon name="chev" size={16} color={C.ink3} strong />} onPress={() => count ? openTrip(next.id, router) : router.push('/trips')} />
      </Panel>
    );
  }
  if (!key || dismissed[key] !== false) return shortcut;
  const notNow = (): void => {
    setDismissed((s) => ({ ...s, [key]: true }));
    AsyncStorage.setItem(key, m.today).catch(() => undefined);
  };
  const review = (): void => {
    const legs = legsOf(m, m.tx.filter((r) => r.occurred_on >= away.since && r.occurred_on <= m.today && m.placeOf(r)?.country_iso === away.country));
    setDraft({ name: legs.length ? tripName(legs) : countryName(away.country), country_iso: away.country, start_on: away.since, end_on: null });
  };
  return (
    <Panel style={{ padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <FlagDisc iso={away.country} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T k="strong">Trip to {countryName(away.country)}?</T>
          <T k="meta">{away.count} purchases {sinceWords(away.since, m.today)}</T>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Btn kind="ghost" label="Not now" onPress={notNow} /></View>
        <View style={{ flex: 1 }}><Btn label="Set dates" onPress={review} /></View>
      </View>
      {draft ? <TripForm m={m} init={draft} onClose={() => setDraft(null)} /> : null}
    </Panel>
  );
}

// trips.ts names the countries it knows; list those rather than copy its table
const COUNTRIES: string[] = (() => {
  const out: string[] = [];
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const iso = String.fromCharCode(a, b); if (iso !== HOME && countryName(iso) !== iso) out.push(iso); }
  return out.sort((x, y) => countryName(x).localeCompare(countryName(y)));
})();

function CountryPick({ value, onPick, onClose }: { value: string | null; onPick: (iso: string | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const opts: [string | null, string][] = [[null, 'Inside Denmark'] as [string | null, string], ...COUNTRIES.map((c): [string, string] => [c, countryName(c)])].filter(([, n]) => !s || n.toLowerCase().includes(s));
  return (
    <Sheet open onClose={onClose} title="Where">
      <Field label="Search" value={q} onChangeText={setQ} placeholder="Country" autoCorrect={false} returnKeyType="search" />
      {opts.length ? (
        <List>{opts.map(([iso, n]) => (
          <Row key={iso ?? 'home'} selected={iso === value} lead={<FlagDisc iso={iso} />} title={n} end={iso === value ? <Icon name="check" strong /> : undefined} onPress={() => { onPick(iso); onClose(); }} />
        ))}</List>
      ) : <T k="note">No country called {q.trim()}.</T>}
    </Sheet>
  );
}

function DateRow({ label, value, minimum, onChange }: { label: string; value: string; minimum?: string; onChange: (d: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, paddingVertical: 8, minHeight: 56 }}>
      <T k="strong">{label}</T>
      {/* iOS only: the compact pill opens the system calendar */}
      <DateTimePicker value={parseYmd(value)} minimumDate={minimum ? parseYmd(minimum) : undefined} mode="date" display="compact" themeVariant="dark" accentColor={C.ink} accessibilityLabel={label}
        onChange={(_, d) => { if (d) onChange(ymd(d)); }} />
    </View>
  );
}

/** Start a trip by hand, or edit one: name, where, the dates. No end date means still travelling. */
export function TripForm({ m, trip, init, link, onClose }: { m: Model; trip?: TripRow; init?: Input; link?: readonly string[]; onClose: () => void }) {
  const trips = useTrips();
  const from = trip ?? init;
  const [name, setName] = useState(from?.name ?? '');
  const [iso, setIso] = useState<string | null>(from?.country_iso === HOME ? null : from?.country_iso ?? null);
  const [start, setStart] = useState(from?.start_on ?? m.today);
  const [end, setEnd] = useState(from?.end_on ?? (start > m.today ? start : m.today));
  const [hasEnd, setHasEnd] = useState(Boolean(from?.end_on || (!trip && m.t.trips.some((x) => x.start_on > start))));
  const [pick, setPick] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endOn = hasEnd ? end : null;
  const clash = overlapOf(m, start, endOn, trip?.id);
  const bad = endOn !== null && endOn < start ? 'The end can’t be before the start.'
    : clash ? `Overlaps ${clash.name}, ${dates(clash.start_on, clash.end_on)}.` : null;
  const save = async (): Promise<void> => {
    const x: Input = { name: name.trim(), country_iso: iso, start_on: start, end_on: endOn };
    const e = trip ? await trips.edit(trip.id, x) : await trips.add(x, link);
    if (e) setErr(e); else onClose();
  };
  return (
    <Sheet open onClose={onClose} title={trip ? 'Edit trip' : 'Add trip'}>
      <Field label="Name" value={name} onChangeText={(v) => { setName(v); setErr(null); }} placeholder={iso ? countryName(iso) : 'Skagen'} autoFocus={!from} returnKeyType="done" maxLength={60} />
      <List>{[
        <Row key="w" lead={<FlagDisc iso={iso} />} title="Where" meta={iso ? countryName(iso) : 'Inside Denmark'} end={<Icon name="chev" size={16} color={C.ink3} strong />} onPress={() => setPick(true)} />,
        <DateRow key="s" label="Start" value={start} onChange={(d) => { setStart(d); if (end < d) setEnd(d); setErr(null); }} />,
        <Toggle key="t" label="Set end date" on={hasEnd} onChange={(v) => { setHasEnd(v); setErr(null); }} />,
        endOn ? <DateRow key="e" label="End" value={endOn} minimum={start} onChange={(d) => { setEnd(d); setErr(null); }} /> : null,
      ]}</List>
      <T k="note">{iso ? 'Purchases abroad on these dates go to Travel. Review earlier purchases after saving.' : 'Shops more than 30 km from Aarhus go to Travel on these days.'}</T>
      <FormErr err={bad ?? err} />
      <Btn label={trip ? 'Save' : 'Save trip'} disabled={!name.trim() || Boolean(bad)} busy={trips.busy} onPress={() => void save()} />
      {pick ? <CountryPick value={iso} onClose={() => setPick(false)} onPick={(v) => { setIso(v); if (!name.trim() && v) setName(countryName(v)); }} /> : null}
    </Sheet>
  );
}
