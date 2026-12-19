// Self-check for trips and debts: node scripts/check-trips.ts
import assert from 'node:assert/strict';
import { abroadNow, applyTrips, backHome, bookedFor, findStays, locate, pastTrips, travelCategoryFor, tripName, type PlaceRow, type TripRow } from '../src/core/domain/trips.ts';
import { applyEvent, eventKindFor } from '../src/core/domain/debts.ts';

const cats = [
  { id: 'food', name: 'Food', parent_id: null }, { id: 'groc', name: 'Groceries', parent_id: 'food' },
  { id: 'bills', name: 'Bills', parent_id: null }, { id: 'travel', name: 'Travel', parent_id: null },
  { id: 'tfood', name: 'Food', parent_id: 'travel' }, { id: 'tstay', name: 'Stay', parent_id: 'travel' },
  { id: 'ttrans', name: 'Transport', parent_id: 'travel' }, { id: 'rent', name: 'Rent', parent_id: null },
  { id: 'trans', name: 'Transport', parent_id: null },
];
assert.equal(travelCategoryFor(cats, 'groc'), 'tfood');
assert.equal(travelCategoryFor(cats, 'bills'), null);
assert.equal(travelCategoryFor(cats, 'tstay'), null);

const places = new Map<string, PlaceRow>([
  ['mercadona', { key: 'mercadona', country_iso: 'ES', city: 'Barcelona', lat: 41.4, lng: 2.2, online: false }],
  ['netto aarhus', { key: 'netto aarhus', country_iso: 'DK', city: 'Aarhus', lat: 56.2, lng: 10.2, online: false }],
  ['norlys', { key: 'norlys', country_iso: null, city: null, lat: null, lng: null, online: true }],
]);
const row = (id: string, name: string, on: string, category_id = 'groc', extra = {}) => ({ id, name, kind: 'expense', occurred_on: on, category_id, amount_minor: 1000, country_iso: null, movement: 'spend', ...extra });
const trip: TripRow = { id: 'tr', user_id: 'u', name: 'Barcelona', country_iso: 'ES', start_on: '2026-08-04', end_on: null, created_at: '' };
const rows = [row('a', 'Mercadona', '2026-08-05'), row('b', 'Netto Aarhus', '2026-08-05'), row('c', 'Norlys', '2026-08-05', 'bills'), row('d', 'Mercadona', '2026-08-06', 'groc', { reason_source: 'you' }), row('e', 'Mercadona', '2026-08-06', 'groc', { trip_exclude: true })];
const got = applyTrips(rows, [trip], places, cats, '2026-08-10');
assert.deepEqual(got.map((r) => [r.id, r.category_id, (r as { trip_id?: string }).trip_id ?? null]), [['a', 'tfood', 'tr'], ['b', 'groc', null], ['c', 'bills', null], ['d', 'groc', 'tr'], ['e', 'groc', null]]);

// Abroad now: two purchases in Spain in the last 3 days, no trip.
assert.deepEqual(abroadNow([row('x', 'Mercadona', '2026-09-01'), row('y', 'Mercadona', '2026-09-02')], places, [], '2026-09-02'), { country: 'ES', since: '2026-09-01', count: 2 });
assert.equal(abroadNow([row('x', 'Mercadona', '2026-09-02')], places, [], '2026-09-02'), null);
// Advance tickets are suggestions for the saved dates, even when they look like a stay.
const poland: TripRow = { ...trip, id: 'pl', country_iso: 'PL', name: 'Kraków', start_on: '2026-12-21', end_on: '2026-12-24' };
const tickets = ['18', '18', '19'].map((day, i) => row('pl-' + i, 'Museum', '2026-12-' + day, 'fun', { currency_code: 'PLN', mcc: '7991', status: 'pending' }));
const early = [...tickets, row('dk', 'Netto Aarhus', '2026-12-19'), row('bill', 'Bill', '2026-12-19', 'bills', { currency_code: 'PLN' })];
assert.deepEqual(abroadNow(early, places, [], '2026-12-19', cats), { country: 'PL', since: '2026-12-18', count: 3 });
assert.equal(abroadNow(early, places, [poland], '2026-12-19', cats), null);
assert.deepEqual(findStays(early, places, [poland], '2026-12-28', undefined, cats), []);
assert.deepEqual(bookedFor(poland, early, places, undefined, cats), ['pl-0', 'pl-1', 'pl-2']);
assert.ok(applyTrips(early, [poland], places, cats, '2026-12-19').every((t) => !t.trip_id));
const reviewed = applyTrips([{ ...tickets[0]!, trip_id: 'pl' }, { ...tickets[1]!, trip_exclude: true }, tickets[2]!], [poland], places, cats, '2026-12-19');
assert.deepEqual(reviewed.map((t) => t.trip_id), ['pl', undefined, undefined]);
assert.deepEqual(bookedFor(poland, reviewed, places, undefined, cats), ['pl-2']);
assert.equal(poland.start_on, '2026-12-21');
const spain = [row('es1', 'Mercadona', '2026-12-19'), row('es2', 'Mercadona', '2026-12-19')];
assert.deepEqual(abroadNow([...early, ...spain], places, [poland], '2026-12-19', cats), { country: 'ES', since: '2026-12-19', count: 2 });
const otherTrip = { ...poland, id: 'es', country_iso: 'ES', start_on: '2026-12-20', end_on: '2026-12-20' };
assert.equal(abroadNow(early, places, [otherTrip, poland], '2026-12-19', cats), null);
assert.deepEqual(bookedFor(poland, early, places, undefined, cats, [otherTrip, poland]), ['pl-0', 'pl-1', 'pl-2']);
assert.equal(abroadNow([tickets[0]!, spain[0]!], places, [], '2026-12-19', cats), null);
const hotel = [{ ...tickets[0]!, mcc: '7011' }];
assert.deepEqual(bookedFor(otherTrip, hotel, places, undefined, cats, [otherTrip, poland]), []);
assert.deepEqual(bookedFor(poland, hotel, places, undefined, cats, [otherTrip, poland]), ['pl-0']);
const excluded = ['moved', 'topup', 'refund', 'person'].map((movement) => ({ ...tickets[0]!, id: movement, movement }));
assert.deepEqual(bookedFor(poland, [...excluded, { ...tickets[1]!, status: 'void' }], places, undefined, cats), []);
const boundary = ['20', '21', '24', '25'].map((day) => row(day, 'Museum', '2026-12-' + day, 'fun', { currency_code: 'PLN' }));
assert.deepEqual(applyTrips(boundary, [poland], places, cats, '2026-12-25').map((t) => t.trip_id), [undefined, 'pl', 'pl', undefined]);
const again = { ...poland, id: 'next', start_on: '2026-12-30', end_on: null };
assert.deepEqual(bookedFor(again, early, places, undefined, cats, [again, poland]), []);
assert.deepEqual(bookedFor(poland, [row('old', 'Shop', '2026-12-01', 'fun', { currency_code: 'PLN' })], places, undefined, cats), []);

// Back home: last purchase abroad on the 6th, Netto on the 8th.
assert.equal(backHome(trip, [row('a', 'Mercadona', '2026-08-06'), row('b', 'Netto Aarhus', '2026-08-08')], places, '2026-08-08'), '2026-08-06');
assert.equal(backHome(trip, [row('a', 'Mercadona', '2026-08-06')], places, '2026-08-08'), null);
// Past trips: 3 purchases abroad with small gaps, then a lone one far later.
const past = pastTrips([row('1', 'Mercadona', '2026-03-01'), row('2', 'Mercadona', '2026-03-03'), row('3', 'Mercadona', '2026-03-06'), row('4', 'Mercadona', '2026-05-01')], places, [], '2026-09-01');
assert.deepEqual(past.map((p) => [p.country, p.start_on, p.end_on, p.count]), [['ES', '2026-03-01', '2026-03-06', 3]]);

// Summer trip as the old app stored it: euro rows, manual countries partly wrong, chains geocoded to Rome/Paris/Aarhus.
const P = (key: string, country_iso: string | null, city: string | null, extra: Partial<PlaceRow> = {}): [string, PlaceRow] => [key, { key, country_iso, city, lat: city ? 1 : null, lng: city ? 1 : null, online: false, ...extra }];
const sp = new Map<string, PlaceRow>([
  P('atm transport', 'IT', 'Milan'), P('high tower in milan', 'IT', 'Milan'), P('carrefour', 'IT', 'Rome'), P('mcdonalds', 'DK', 'Aarhus'),
  P('souvenir store', 'FR', 'Paris'), P('alassio hotel', 'IT', 'Alassio'), P('tickets alassio', 'IT', 'Alassio'), P('stand by monaco', 'MC', 'Monaco'),
  P('monoprix', 'FR', null, { chain: true }), P('trentalia', 'IT', 'Rome'), P('rema 1000 tilst', 'DK', 'Tilst'), P('rent', 'DK', 'Aarhus'), P('dsb', 'DK', 'Aarhus'),
  P('supermarket shop', 'DK', null), P('dinner together', 'DK', null), P('lime', null, null, { online: true }), P('trainline', null, null, { online: true }), P('getyourguide', null, null, { online: true }), P('claude', null, null, { online: true }),
]);
const eur = { currency_code: 'EUR' };
const summer = [
  row('dsb', 'DSB', '2026-04-25', 'ttrans', { mcc: '4112' }), row('b1', 'Trainline', '2026-06-22', 'ttrans'), row('b2', 'Trentalia', '2026-06-22', 'ttrans', { country_iso: 'DK' }), row('b3', 'Getyourguide', '2026-06-23', 'tfood'),
  row('h1', 'Rema 1000 Tilst', '2026-06-24'), row('a1', 'ATM transport', '2026-06-24', 'ttrans', eur), row('a2', 'Carrefour', '2026-06-25', 'groc', eur), row('a3', 'High Tower In Milan', '2026-06-25', 'groc', eur),
  row('a4', 'Lime', '2026-06-26', 'ttrans', eur), row('a5', 'Souvenir store', '2026-06-28', 'groc', { ...eur, country_iso: 'FR' }), row('a6', 'Souvenir store', '2026-06-29', 'groc', { ...eur, country_iso: 'FR' }),
  row('a7', 'Alassio Hotel', '2026-06-30', 'tstay', { ...eur, country_iso: 'FR' }),
  row('n1', 'Rent', '2026-07-01', 'rent'), row('n2', 'Top up', '2026-07-01', 'groc'), row('n3', 'IF - BS IF SKADEFORSIKRING', '2026-07-01', 'groc'),
  row('a8', 'Carrefour', '2026-07-02', 'groc', { ...eur, country_iso: 'DK' }), row('a9', 'McDonalds', '2026-07-02', 'groc', eur), row('a10', 'Tickets alassio', '2026-07-03', 'ttrans', eur),
  row('a11', 'Monoprix', '2026-07-03', 'groc', eur), row('a12', 'Stand By Monaco', '2026-07-05', 'groc', eur), row('a13', 'Carrefour', '2026-07-05', 'groc', eur), row('a14', 'City Locker', '2026-07-06', 'tstay', eur),
  // Typed in kroner: on the way out it is home, on the last day it is the stay (the chain's Aarhus is a guess).
  row('h0', 'Fuel', '2026-06-24', 'ttrans'), row('a15', 'McDonalds', '2026-07-06', 'groc', { source: 'manual' }),
  // Bank rows in kroner at real Danish shops (Danish text, no town) during the stay: someone at home, not the trip.
  row('h3', 'Supermarket shop', '2026-07-02', 'groc', { source: 'bank' }), row('h4', 'Dinner together', '2026-07-03', 'groc', { source: 'bank' }),
  row('h2', 'Rema 1000 Tilst', '2026-07-07'),
  // The way there and back, paid at home in kroner: fuel and the train the day before, airport parking the day after.
  row('w1', 'Q8 Aarhus', '2026-06-23', 'trans', { mcc: '5542', source: 'bank' }), row('w2', 'DSB', '2026-06-23', 'trans', { mcc: '4112', source: 'bank' }),
  row('w3', 'Apcoa', '2026-07-07', 'trans', { mcc: '7523', source: 'bank' }), row('w4', 'Taxa', '2026-07-07', 'trans', { trip_exclude: true }),
  // Paid abroad online, from home: never a stay.
  row('o1', 'Claude', '2026-10-26', 'groc', { currency_code: 'USD' }), row('o2', 'Claude', '2026-10-27', 'groc', { currency_code: 'USD' }), row('o3', 'Claude', '2026-10-28', 'groc', { currency_code: 'USD' }),
];
const at = locate(summer, sp, cats);
// Guessed chain cities give way to the real city of the stay; a wrong manual country never beats a named place.
assert.deepEqual(['a1', 'a2', 'a7', 'a8', 'a9', 'a13', 'a14'].map((id) => at.get(id)!.city), ['Milan', 'Milan', 'Alassio', 'Alassio', 'Alassio', 'Monaco', 'Monaco']);
// A city named the next day beats a manual country; with none that near, the manual country stays.
assert.deepEqual([at.get('a6')!.country, at.get('a6')!.city, at.get('a5')!.country, at.get('a5')!.city], ['IT', 'Alassio', 'FR', null]);
// A one-country chain keeps its country even beside a named city.
assert.deepEqual([at.get('a11')!.country, at.get('a11')!.city], ['FR', null]);
assert.equal(at.get('n1')!.sure, 'none');
const stays = findStays(summer, sp, [], '2026-11-29', undefined, cats);
assert.equal(stays.length, 1);
const st = stays[0]!;
assert.deepEqual([st.start_on, st.end_on, [...st.countries].sort()], ['2026-06-24', '2026-07-06', ['FR', 'IT', 'MC']]);
// Groceries at home on the way out (Rema 1000), rent and transfers on 1 Jul stay out (and do not end the stay);
// the way there and back (fuel, train, tour the day before, airport parking the day after) counts without moving the dates.
assert.deepEqual(st.ids, ['b3', 'w1', 'w2', 'a1', 'h0', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15', 'w3']);
assert.equal(st.count, 20);
assert.equal(tripName(st.legs), 'Milan, Alassio & Monaco');
assert.deepEqual(st.legs.map((l) => [l.country, l.city, l.from.slice(5), l.to.slice(5)]), [['IT', 'Milan', '06-24', '06-26'], ['FR', null, '06-28', '06-28'], ['IT', 'Alassio', '06-29', '07-03'], ['MC', 'Monaco', '07-05', '07-06']]);
// Two days before is booked ahead, not the way there.
assert.deepEqual(st.booked, ['b1', 'b2']);
const summerTrip: TripRow = { ...trip, id: 'summer', name: 'Summer', country_iso: 'IT', start_on: '2026-06-24', end_on: '2026-07-06' };
assert.deepEqual(bookedFor(summerTrip, summer, sp, undefined, cats), ['b1', 'b2']);
// A booking goes to the first trip after it, not to a later one.
const later: TripRow = { ...summerTrip, id: 'later', start_on: '2026-09-01', end_on: '2026-09-05' };
assert.deepEqual(bookedFor(later, summer, sp, undefined, cats, [summerTrip, later]), []);
assert.deepEqual(bookedFor(summerTrip, summer, sp, undefined, cats, [summerTrip, later]), ['b1', 'b2']);
assert.equal(tripName([]), 'Trip abroad');
assert.equal(tripName([{ country: 'PL', city: 'Poronin', from: '2025-01-17', to: '2025-01-20' }, { country: 'BG', city: null, from: '2025-01-23', to: '2025-01-26' }]), 'Poronin & Bulgaria');
// A meal filed under Travel with a restaurant card code is not a booking.
assert.deepEqual(bookedFor(summerTrip, [...summer, row('m1', 'Bao Mebu', '2026-05-28', 'tfood', { mcc: '5812' })], sp, undefined, cats), ['b1', 'b2']);
assert.equal(tripName([{ country: 'IT', city: null, from: '2026-06-24', to: '2026-06-27' }, { country: 'FR', city: null, from: '2026-06-28', to: '2026-06-29' }]), 'Italy & France');
// A saved trip covers it: nothing to suggest; a row linked by hand joins its trip whatever its date.
assert.equal(findStays(summer, sp, [summerTrip], '2026-11-29', undefined, cats).length, 0);
const applied = applyTrips(summer.map((r) => (r.id === 'b1' ? { ...r, trip_id: 'summer' } : r)), [summerTrip], sp, cats, '2026-11-29');
const byId = new Map(applied.map((r) => [r.id, r]));
assert.equal(byId.get('b1')!.trip_id, 'summer');
assert.equal(byId.get('a2')!.category_id, 'tfood');
assert.equal(byId.get('n1')!.trip_id, undefined);
assert.equal(byId.get('h1')!.trip_id, undefined);
// A saved trip takes the way there and back too (moved to Travel), not groceries, not a row marked out, not two days before.
assert.deepEqual(['w1', 'w2', 'h0', 'w3', 'b3'].map((id) => [byId.get(id)!.trip_id, byId.get(id)!.category_id]), [['summer', 'ttrans'], ['summer', 'ttrans'], ['summer', 'ttrans'], ['summer', 'ttrans'], ['summer', 'tfood']]);
assert.deepEqual(['w4', 'b2', 'h2'].map((id) => byId.get(id)!.trip_id), [undefined, undefined, undefined]);
assert.deepEqual(abroadNow(summer, sp, [], '2026-07-02', cats), { country: 'IT', since: '2026-06-30', count: 3 });
assert.equal(abroadNow(summer, sp, [], '2026-10-28', cats), null);
assert.equal(backHome({ ...summerTrip, end_on: null }, summer, sp, '2026-07-09', cats), '2026-07-06');
// A day with only purchases at home splits a stay even inside the 3-day gap.
assert.equal(findStays([row('1', 'Mercadona', '2026-03-01'), row('2', 'Mercadona', '2026-03-02'), row('h', 'Netto Aarhus', '2026-03-04'), row('3', 'Mercadona', '2026-03-06')], places, [], '2026-09-01').length, 0);

// A bank that books everything in kroner (Lunar): abroad shows only in placed shops; the old geocoder's Aarhus for a small shop is no home.
const lp = new Map<string, PlaceRow>([
  P('circle k iru', 'EE', 'Iru'), P('koogi pood', 'EE', null), P('vanalinna kohvik tallinn', 'EE', 'Tallinn'), P('shaurma kebab', 'DK', 'Aarhus'),
  P('lidl276horsens3', 'DK', 'Horsens'), P('air baltic', 'LV', null), P('citybee.lt', 'LT', null, { chain: true }),
]);
const dkk = (id: string, name: string, on: string, mcc: string, place_key: string | null = null) => row(id, name, on, 'groc', { currency_code: 'DKK', source: 'bank', mcc, place_key });
const lunar = [
  dkk('l0', 'Lidl276horsens3', '2025-07-24', '5411'), dkk('f0', 'Air Baltic', '2025-07-24', '4511'),
  dkk('l1', 'Circle K Iru', '2025-07-26', '5541'), dkk('l2', 'Koogi pood', '2025-07-27', '5499'), dkk('l3', 'Shaurma Kebab', '2025-07-27', '5814'),
  // A day with only a guessed-Aarhus shop and an unplaced one: still away, not a day home.
  dkk('l4', 'Shaurma Kebab', '2025-07-28', '5814'), dkk('l5', 'Toilet Service Paygo', '2025-07-28', '7299'),
  dkk('l6', 'Bao Mebu', '2025-07-29', '5812'), dkk('l7', 'Vanalinna Kohvik Tallinn', '2025-07-30', '5812'), dkk('l8', 'Koogi pood', '2025-07-31', '5499'),
  dkk('l9', 'Lidl276horsens3', '2025-08-02', '5411'),
  // Car sharing on a Lithuanian domain only: a stay in Lithuania with no city.
  dkk('c1', 'CityBee', '2025-10-15', '7512', 'citybee.lt'), dkk('c2', 'CityBee', '2025-10-16', '7512', 'citybee.lt'), dkk('c3', 'CityBee', '2025-10-18', '7512', 'citybee.lt'),
];
const ls = findStays(lunar, lp, [], '2026-11-29', undefined, cats);
assert.deepEqual(ls.map((s) => [s.start_on, s.end_on, s.countries, tripName(s.legs)]), [['2025-10-15', '2025-10-18', ['LT'], 'Lithuania'], ['2025-07-26', '2025-07-31', ['EE'], 'Iru & Tallinn']]);
// The flight booked from home in kroner is not a day abroad; the guessed and unplaced rows join the stay, home before and after stays out.
assert.deepEqual(ls[1]!.ids, ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8']);
const ll = locate(lunar, lp, cats);
assert.deepEqual(['l3', 'l4', 'l6', 'l0', 'f0'].map((id) => [ll.get(id)!.country, ll.get(id)!.sure]), [['EE', 'weak'], ['EE', 'weak'], ['EE', 'weak'], ['DK', 'strong'], ['LV', 'weak']]);

// Debts: money in grows a loan, money out repays it; undo restores.
assert.equal(eventKindFor('loan', { kind: 'income' }), 'borrowed');
assert.equal(eventKindFor('owed', { kind: 'expense' }), 'lent');
const d = applyEvent({ principal_minor: 1000, remaining_minor: 1000 }, 'loan', 'borrowed', 500);
assert.deepEqual(d, { principal_minor: 1500, remaining_minor: 1500, status: 'open' });
const paid = applyEvent(d, 'loan', 'repaid', 1500);
assert.deepEqual(paid, { principal_minor: 1500, remaining_minor: 0, status: 'closed' });
assert.deepEqual(applyEvent(paid, 'loan', 'repaid', 1500, true), { principal_minor: 1500, remaining_minor: 1500, status: 'open' });
// Inside Denmark: Copenhagen counts, Aarhus does not.
const cph = new Map<string, PlaceRow>([['cafe copenhagen', { key: 'cafe copenhagen', country_iso: 'DK', city: 'Copenhagen', lat: 55.68, lng: 12.57, online: false }], ['netto aarhus', places.get('netto aarhus')!]]);
const home: TripRow = { ...trip, id: 'dk', country_iso: null };
assert.deepEqual(applyTrips([row('a', 'Cafe Copenhagen', '2026-08-05'), row('b', 'Netto Aarhus', '2026-08-05')], [home], cph, cats, '2026-08-10').map((r) => r.category_id), ['tfood', 'groc']);
console.log('trips and debts ok');
