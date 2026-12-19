// Trips: while one runs, purchases abroad count in the Travel categories. Pure; dates are YYYY-MM-DD.
// Home is Aarhus, Denmark. A trip with no country (or DK) is a trip inside Denmark: shops away from Aarhus count.

export const HOME = 'DK'
/** The owner's home city (Aarhus); a trip inside Denmark counts shops further than 30 km from it. */
const HOME_AT: [number, number] = [56.1572, 10.2107]
const kmFrom = ([a, b]: [number, number], lat: number, lng: number): number => {
  const r = Math.PI / 180, x = (lng - b) * r * Math.cos(((lat + a) / 2) * r), y = (lat - a) * r
  return Math.sqrt(x * x + y * y) * 6371
}

export type TripRow = { id: string; user_id: string; name: string; country_iso: string | null; start_on: string; end_on: string | null; created_at: string }
export type PlaceRow = { key: string; country_iso: string | null; city: string | null; lat: number | null; lng: number | null; online: boolean; chain?: boolean }
type Cat = { id: string; name: string; parent_id: string | null }
export type TripTx = {
  id: string; name: string; kind: string; occurred_on: string; category_id: string | null; amount_minor: number
  merchant_key?: string | null; country_iso: string | null; movement?: string | null; reason_source?: string | null
  counterparty_person_id?: string | null; is_shared_topup?: boolean; trip_exclude?: boolean; trip_include?: boolean; status?: string | null; place_key?: string | null
  currency_code?: string | null; mcc?: string | null; trip_id?: string | null; bank_transaction_id?: string | null; source?: string | null
}

/** The key places are stored by. Keep in step with supabase/functions/_shared/places.ts placeKey. */
export const placeKey = (t: { place_key?: string | null; merchant_key?: string | null; name: string }): string => (t.place_key || t.merchant_key || t.name).trim().toLowerCase()

const NOT_SPEND = new Set(['moved', 'topup', 'person', 'ignore', 'income', 'refund'])
/** A purchase that a trip could be about: money out to a shop. */
export const isPurchase = (t: TripTx): boolean => t.kind === 'expense' && t.status !== 'void' && !t.is_shared_topup && !t.counterparty_person_id && !NOT_SPEND.has(t.movement ?? '')

const covers = (trip: TripRow, date: string, today: string): boolean => date >= trip.start_on && date <= (trip.end_on ?? today)
export const tripOn = (trips: readonly TripRow[], date: string, today: string): TripRow | null => trips.find((tr) => covers(tr, date, today)) ?? null
export const isDomestic = (trip: TripRow): boolean => !trip.country_iso || trip.country_iso === HOME

// Which parent goes to which Travel child, by name (categories are named, not fixed ids).
const TO_TRAVEL: [RegExp, RegExp][] = [
  [/^(food|groceries|restaurants?|coffee)$/i, /^food$/i],
  [/^transport$/i, /^transport$/i],
  [/^shopping$/i, /^shopping$/i],
  [/^(entertainment|leisure|fun|sport)$/i, /^entertainment$/i],
]

/** The Travel category a category maps to on a trip (the child's own name first, then its parent's), or null when it stays. */
export const travelCategoryFor = (cats: readonly Cat[], categoryId: string | null): string | null => {
  if (!categoryId) return null
  const byId = new Map(cats.map((c) => [c.id, c]))
  const c = byId.get(categoryId)
  if (!c) return null
  const parent = c.parent_id ? byId.get(c.parent_id) : c
  const travel = cats.find((x) => !x.parent_id && /^travel$/i.test(x.name))
  if (!travel || !parent || parent.id === travel.id) return null
  const rule = TO_TRAVEL.find(([from]) => from.test(c.name)) ?? TO_TRAVEL.find(([from]) => from.test(parent.name))
  // Travel without that child still collects it.
  return rule ? cats.find((x) => x.parent_id === travel.id && rule[1].test(x.name))?.id ?? travel.id : null
}

const parentName = (cats: readonly Cat[], categoryId: string | null): string => {
  const c = cats.find((x) => x.id === categoryId)
  return (c?.parent_id ? cats.find((x) => x.id === c.parent_id) : c)?.name ?? ''
}
/** A category under Travel (flights, hotels...). */
const isTravel = (cats: readonly Cat[], categoryId: string | null): boolean => /^travel$/i.test(parentName(cats, categoryId))

const DAY = 86_400_000
const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const daysApart = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b)) / DAY

export type Sure = 'strong' | 'weak' | 'none'
/** Where a row most likely happened. `sure` is how much it says about being away; country null with sure ≠ none means abroad, country unknown. */
export type Where = { country: string | null; city: string | null; lat: number | null; lng: number | null; online: boolean; sure: Sure }

// Bills, money moved and subscriptions say nothing about where you are, and are never trip spending.
const NEUTRAL_CAT = /^(bills|rent|transfers?|income|subscriptions?|insurance|tax(es)?|savings?|housing|utilities)$/i
const NEUTRAL_NAME = /\b(top[ -]?up|overf[øo]r|mobilepay|mob\.?pay|moved to|bs|betalingsservice|a-kasse|husleje)\b|revolut\*|^(rent|tax|skat)$/i
const NEUTRAL_MCC = new Set(['4814', '4816', '4829', '4899', '4900', '6300', '9311', '9399'])
const isNeutral = (t: TripTx, cats?: readonly Cat[]): boolean => !isPurchase(t) || NEUTRAL_NAME.test(t.name.trim()) || NEUTRAL_MCC.has(t.mcc ?? '') || Boolean(cats && NEUTRAL_CAT.test(parentName(cats, t.category_id)))

// A currency used by one country names it; the euro does not.
const CUR_COUNTRY: Record<string, string> = { SEK: 'SE', NOK: 'NO', GBP: 'GB', USD: 'US', CHF: 'CH', PLN: 'PL', CZK: 'CZ', HUF: 'HU', ISK: 'IS', TRY: 'TR', JPY: 'JP', THB: 'TH', CAD: 'CA', AUD: 'AU', RON: 'RO' }
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const named = (p: PlaceRow): boolean => Boolean(p.city && fold(p.key).includes(fold(p.city).slice(0, 5)))
// A city the key does not name is the geocoder's guess (old geocodes put city-less names abroad in the capital and every small shop in Aarhus), and so is a chain's.
const guessed = (p: PlaceRow): boolean => Boolean(p.chain) || Boolean(p.city && !named(p))

/** A row's own evidence. fixed: never takes a stay's place (bills, kroner apps); kroner: paid in DKK; guess: its place is a chain or a guessed city; named: its text names its city; brand: a one-country chain (Monoprix) fixes the country. */
function evidence(t: TripTx, places: ReadonlyMap<string, PlaceRow>, cats?: readonly Cat[]): { w: Where; fixed: boolean; kroner: boolean; guess: boolean; named: boolean; brand: boolean } {
  const p = places.get(placeKey(t)) ?? null
  const online = Boolean(p?.online)
  const foreign = Boolean(t.currency_code && t.currency_code !== 'DKK')
  const weak = p ? guessed(p) : false
  const brand = Boolean(p?.chain && p.country_iso && p.country_iso !== HOME)
  const base = { fixed: false, kroner: !foreign, guess: weak, named: false, brand }
  const at = (sure: Sure, country: string | null, real: boolean): Where => ({ country, city: real ? p?.city ?? null : null, lat: real ? p?.lat ?? null : null, lng: real ? p?.lng ?? null : null, online, sure })
  if (isNeutral(t, cats)) return { ...base, w: at('none', p?.country_iso ?? (foreign ? null : t.country_iso), !weak), fixed: true }
  // A place's country abroad is evidence even paid in kroner (some banks book every payment abroad in kroner), a one-country brand's too; its city only when the text names it.
  // Home is evidence only at a named town or a Danish shop with no town: a guessed Aarhus says nothing.
  // A flight or booking site is bought from anywhere, so in kroner it does not say you were there (a local tour agency does).
  const booking = !foreign && (TRAVEL_NAME.test(t.name) || /^(3\d{3}|4511)$/.test(t.mcc ?? ''))
  if (p && !online && p.country_iso && (p.country_iso === HOME ? !weak && !foreign : !booking)) return { ...base, w: at('strong', p.country_iso, !weak), named: !weak && named(p) }
  // The row's own country is a hint, and DK is wrong on rows paid in another currency.
  const hint = t.country_iso && !(foreign && t.country_iso === HOME) ? t.country_iso : null
  const country = (brand ? p!.country_iso : null) ?? hint ?? (p?.country_iso && !(foreign && p.country_iso === HOME) ? p.country_iso : null) ?? (foreign ? CUR_COUNTRY[t.currency_code!] ?? null : null)
  // Foreign currency at a shop is abroad; in an app (Lime, Claude) it only hints.
  if (foreign) return { ...base, w: at(online ? 'weak' : 'strong', country, false) }
  return { ...base, w: at(country && !online ? 'weak' : 'none', online ? null : country, false), fixed: online }
}

const isAway = (w: Where | undefined): boolean => Boolean(w && w.sure !== 'none' && w.country !== HOME)
/** Runs of days with strong abroad evidence: gaps up to 3 days, unless a day between has only purchases at home. */
function spansOf(rows: readonly TripTx[], where: ReadonlyMap<string, Where>): [string, string][] {
  const away = new Set<string>(), home = new Set<string>()
  for (const t of rows) {
    const w = where.get(t.id)
    if (w?.sure === 'strong') (w.country === HOME ? home : away).add(t.occurred_on)
  }
  const out: [string, string][] = []
  for (const d of [...away].sort()) {
    const last = out.at(-1)
    if (last && d <= addDays(last[1], 4) && ![...home].some((h) => h > last[1] && h < d)) last[1] = d
    else out.push([d, d])
  }
  return out
}

/** Where each purchase most likely happened: row, place, currency, card-present vs online, and the days around it. */
export function locate(rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, cats?: readonly Cat[]): Map<string, Where> {
  const own = new Map(rows.map((t) => [t.id, evidence(t, places, cats)]))
  const where = new Map([...own].map(([id, e]) => [id, e.w]))
  const spans = spansOf(rows, where)
  // Only a city named in the shop's own text is evidence; a geocoder's city for a bare brand (Primark → Kiel) is a guess.
  const anchors = rows.flatMap((t) => { const { w, named } = own.get(t.id)!; return w.sure === 'strong' && w.country !== HOME && named ? [{ on: t.occurred_on, w }] : [] })
  // Inside a stay, a row without a real city takes the city named that day or the next/previous one (a manual country is often wrong),
  // else the nearest one in its own country. Kroner rows join only after the first day (before it you were still home),
  // and then also at a chain or guessed place (prices typed without the currency, chains placed in Aarhus).
  for (const t of rows) {
    const { w, fixed, kroner, guess, named, brand } = own.get(t.id)!
    const on = t.occurred_on
    const span = spans.find(([a, b]) => on >= a && on <= b)
    const home = w.country === HOME
    // On the first day an unplaced kroner row is still home, unless it is filed under Travel (a meal at the airport or on arrival).
    if (!span || fixed || (home ? !(guess && on > span[0]) : named) || (kroner && on === span[0] && !(w.country && !home) && !(cats && isTravel(cats, t.category_id)))) continue
    const pick = (ok: (a: { on: string; w: Where }) => boolean) => anchors.filter((a) => a.on >= span[0] && a.on <= span[1] && ok(a)).sort((x, y) => daysApart(x.on, on) - daysApart(y.on, on) || x.on.localeCompare(y.on))[0]
    const c = home ? null : w.country
    const a = pick((x) => x.on === on && x.w.country === c) ?? (brand ? undefined : pick((x) => daysApart(x.on, on) <= 1)) ?? pick((x) => !c || x.w.country === c)
    const sure: Sure = w.sure === 'strong' && !home ? 'strong' : 'weak'
    where.set(t.id, a ? { ...a.w, online: w.online, sure } : home ? { ...w, country: null, city: null, lat: null, lng: null, sure } : { ...w, sure })
  }
  return where
}

/**
 * Rows as the screens see them: purchases during a trip carry its id, and the ones it is about move to the Travel
 * child of their category. A row linked to a trip by hand (trip_id) belongs to it whatever its date.
 * Your own picks (reason_source 'you') and rows marked "not part of the trip" stay put. `where` = locate(rows) when already known.
 */
export function applyTrips<T extends TripTx>(rows: readonly T[], trips: readonly TripRow[], places: ReadonlyMap<string, PlaceRow>, cats: readonly Cat[], today: string, where: ReadonlyMap<string, Where> = locate(rows, places, cats)): (T & { trip_id?: string | null; home_category_id?: string | null })[] {
  if (!trips.length) return rows as T[]
  const memo = new Map<string, string | null>()
  const travelOf = (id: string | null): string | null => { const k = id ?? ''; if (!memo.has(k)) memo.set(k, travelCategoryFor(cats, id)); return memo.get(k)! }
  return rows.map((t) => {
    const linked = t.trip_id ? trips.find((x) => x.id === t.trip_id) : undefined
    if (!linked && (!isPurchase(t) || t.trip_exclude)) return t
    const way = !linked && isWayBuy(t, cats) ? trips.find((x) => isEdge(t.occurred_on, x.start_on, x.end_on)) : undefined
    const trip = linked ?? tripOn(trips, t.occurred_on, today) ?? way
    if (!trip) return t
    const w = where.get(t.id)
    // Away: bought abroad (or, on a trip inside Denmark, at a known shop), already Travel (flights, hotels), the way there or back, or added by hand.
    const away = Boolean(linked) || t.trip_include || isTravel(cats, t.category_id) || way?.id === trip.id || (isDomestic(trip) ? Boolean(w && w.sure !== 'none' && !w.online && w.lat !== null && w.lng !== null && kmFrom(HOME_AT, w.lat, w.lng) > 30) : isAway(w))
    if (!away) return t
    const travel = t.reason_source === 'you' ? null : travelOf(t.category_id)
    return travel ? { ...t, trip_id: trip.id, home_category_id: t.category_id, category_id: travel } : { ...t, trip_id: trip.id }
  })
}

const mostCommon = (xs: readonly string[]): string => {
  const n = new Map<string, number>()
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]![0]
}

// A destination match in the two weeks before departure is worth reviewing, never proof of arrival.
export function earlyTripFor(t: TripTx, trips: readonly TripRow[], places: ReadonlyMap<string, PlaceRow>, cats?: readonly Cat[]): TripRow | undefined {
  if (t.trip_id || t.trip_exclude) return
  const on = t.occurred_on
  let next: TripRow | undefined
  let destination: string | undefined
  for (const trip of trips) {
    if (covers(trip, on, on)) return
    if (trip.start_on <= on || isDomestic(trip) || (next && trip.start_on >= next.start_on) || daysApart(on, trip.start_on) > 14) continue
    if (!destination) {
      const { w } = evidence(t, places, cats)
      if (!isAway(w) || !w.country) return
      destination = w.country
    }
    if (trip.country_iso === destination) next = trip
  }
  return next
}

/** Two recent purchases in the same country, outside saved trips. */
export function abroadNow(rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, trips: readonly TripRow[], today: string, cats?: readonly Cat[]): { country: string; since: string; count: number } | null {
  if (tripOn(trips, today, today)) return null
  const from = addDays(today, -2)
  const recent = rows.filter((t) => t.occurred_on >= from && t.occurred_on <= today && !t.trip_id && !t.trip_exclude && !tripOn(trips, t.occurred_on, today) && !earlyTripFor(t, trips, places, cats))
  const where = locate(recent, places, cats)
  const known = recent.flatMap((t) => {
    const w = where.get(t.id)
    return w?.sure === 'strong' && w.country && w.country !== HOME ? [w.country] : []
  })
  if (known.length < 2) return null
  const country = mostCommon(known)
  const dates = recent.filter((t) => where.get(t.id)?.sure === 'strong' && where.get(t.id)?.country === country).map((t) => t.occurred_on).sort()
  return dates.length < 2 ? null : { country, since: dates[0]!, count: dates.length }
}

/** "Back home?": an open trip abroad whose last purchase abroad was 2+ days before a card purchase at home. */
export function backHome(trip: TripRow, rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, today: string, cats?: readonly Cat[]): string | null {
  if (trip.end_on || isDomestic(trip)) return null
  const where = locate(rows, places, cats)
  const inTrip = rows.filter((t) => t.occurred_on >= trip.start_on)
  const lastAway = inTrip.filter((t) => where.get(t.id)?.sure === 'strong' && isAway(where.get(t.id))).map((t) => t.occurred_on).sort().at(-1) ?? trip.start_on
  const homeAfter = inTrip.some((t) => { const w = where.get(t.id); return t.occurred_on > lastAway && w?.sure === 'strong' && w.country === HOME })
  return homeAfter && today >= addDays(lastAway, 2) ? lastAway : null
}

// Booked ahead: travel card codes (airlines 3000–3999, trains, ferries, flights, agencies, hotels, car hire) and names.
const TRAVEL_MCC = new Set(['4111', '4112', '4131', '4411', '4511', '4722', '7011', '7512'])
const TRAVEL_NAME = /trainline|tren[it]?talia|ryanair|easyjet|wizz ?air|\bsas\b|norwegian|booking\.com|airbnb|get ?your ?guide|hotels\.com|kiwi\.com|expedia|flixbus|lufthansa|\bklm\b|vueling|hostelworld|airport|lufthavn|cph parking/i
// The Travel category only for rows without a card code: a bank row's code is the truth, and meals abroad often sit in Travel.
const isTravelBuy = (t: TripTx, cats?: readonly Cat[]): boolean => TRAVEL_NAME.test(t.name) || TRAVEL_MCC.has(t.mcc ?? '') || /^3\d{3}$/.test(t.mcc ?? '') || Boolean(!t.mcc && cats && isTravel(cats, t.category_id))
// Getting there and back: fuel, parking, taxi, tolls, or a Transport category (typed-in rows have no card code). Only on a trip's edge days, never months ahead.
const WAY_MCC = new Set(['5541', '5542', '7523', '4121', '4784'])
const isWayBuy = (t: TripTx, cats?: readonly Cat[]): boolean => isPurchase(t) && !isNeutral(t, cats) && (isTravelBuy(t, cats) || WAY_MCC.has(t.mcc ?? '') || Boolean(cats && /^transport$/i.test(parentName(cats, t.category_id))))
/** The day before a trip, its first and last day, and the day after: a travel purchase at home then is the way there or back. */
const isEdge = (on: string, start: string, end: string | null): boolean => on === addDays(start, -1) || on === start || (end !== null && (on === end || on === addDays(end, 1)))
function booked(rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, start: string, countries: ReadonlySet<string>, cost: (t: TripTx) => number, cats: readonly Cat[] | undefined, others: readonly { start_on: string; end_on: string | null }[]): string[] {
  const from = addDays(start, -180)
  return rows.filter((t) => {
    if (t.occurred_on < from || t.occurred_on >= addDays(start, -1) || t.trip_exclude || t.trip_id || isNeutral(t, cats) || !isTravelBuy(t, cats) || cost(t) <= 0) return false
    // It belongs to the first trip or stay after it (or to the one it was bought on).
    if (others.some((x) => x.start_on < start && (x.start_on > t.occurred_on || t.occurred_on <= (x.end_on ?? start)))) return false
    // The place's own country (bought from home, so the row's DK says nothing): a trip country, unknown or online.
    const p = places.get(placeKey(t))
    return !p || p.online || !p.country_iso || countries.has(p.country_iso)
  }).map((t) => t.id)
}

/** The countries a trip was in, most spent first (home left out). */
export function tripCountries(trip: TripRow, rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, today: string, cost: (t: TripTx) => number = (t) => t.amount_minor, cats?: readonly Cat[]): string[] {
  const where = locate(rows, places, cats)
  const sum = new Map<string, number>(trip.country_iso && trip.country_iso !== HOME ? [[trip.country_iso, 0]] : [])
  for (const t of rows) {
    const c = where.get(t.id)?.country
    if (c && c !== HOME && isAway(where.get(t.id)) && (t.trip_id === trip.id || (!t.trip_id && covers(trip, t.occurred_on, today)))) sum.set(c, (sum.get(c) ?? 0) + cost(t))
  }
  return [...sum].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}

/** Purchases made before a trip that are about it: flights, trains, hotels, tours, airport parking, booked up to ~6 months ahead (the day before belongs to the trip itself). Pass `trips` so a booking goes only to the first trip (or unsaved stay) after it. */
export function bookedFor(trip: TripRow, rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, cost: (t: TripTx) => number = (t) => t.amount_minor, cats?: readonly Cat[], trips: readonly TripRow[] = []): string[] {
  const saved = trips.length ? trips : [trip]
  const others = [...saved.filter((x) => x.id !== trip.id), ...findStays(rows, places, saved, '9999-12-31', cost, cats).filter((x) => x.end_on > x.start_on && x.countries.length)]
  const bookings = new Set(booked(rows, places, trip.start_on, new Set(tripCountries(trip, rows, places, trip.end_on ?? '9999-12-31', cost, cats)), cost, cats, others))
  return rows.filter((t) => {
    const match = earlyTripFor(t, saved, places, cats)
    return match ? match.id === trip.id && cost(t) > 0 : bookings.has(t.id)
  }).map((t) => t.id)
}

export type Leg = { country: string; city: string | null; from: string; to: string }
export type Stay = { start_on: string; end_on: string; countries: string[]; legs: Leg[]; ids: string[]; booked: string[]; count: number; minor: number }

const topBy = (xs: readonly [string, number][]): string | null => {
  const n = new Map<string, number>()
  for (const [k, v] of xs) n.set(k, (n.get(k) ?? 0) + v)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Stays away from home no saved trip covers, newest first: 3+ purchases abroad, gaps of at most 3 days. `cost` = what a row cost you; pass `cats` so bills and transfers stay out. */
export function findStays(rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, trips: readonly TripRow[], today: string, cost: (t: TripTx) => number = (t) => t.amount_minor, cats?: readonly Cat[]): Stay[] {
  const where = locate(rows, places, cats)
  const cutoff = addDays(today, -2)
  const free = rows.filter((t) => t.occurred_on < cutoff && !t.trip_id && !t.trip_exclude && !tripOn(trips, t.occurred_on, today) && !earlyTripFor(t, trips, places, cats))
  // A booking goes to the first stay after it with a known country that lasted more than a day (day trips are by car).
  const claimed = new Set<string>()
  return spansOf(free, where).flatMap(([a, b]) => {
    const xs = free.filter((t) => t.occurred_on >= a && t.occurred_on <= b && isAway(where.get(t.id))).sort((x, y) => x.occurred_on.localeCompare(y.occurred_on))
    if (xs.length < 3) return []
    // Each day is where most was spent; consecutive days in one place make a leg (a day without a city joins its country's leg).
    const legs: Leg[] = []
    for (const on of [...new Set(xs.map((t) => t.occurred_on))]) {
      const day = xs.filter((t) => t.occurred_on === on).map((t) => ({ w: where.get(t.id)!, c: Math.max(cost(t), 1) }))
      const country = topBy(day.flatMap((d) => (d.w.country ? [[d.w.country, d.c] as [string, number]] : [])))
      if (!country) continue
      const city = topBy(day.flatMap((d) => (d.w.country === country && d.w.city ? [[d.w.city, d.c] as [string, number]] : [])))
      const last = legs.at(-1)
      if (last && last.country === country && (!city || !last.city || last.city === city)) { last.to = on; last.city ??= city }
      else legs.push({ country, city, from: on, to: on })
    }
    const spent = new Map<string, number>()
    for (const t of xs) { const c = where.get(t.id)!.country; if (c) spent.set(c, (spent.get(c) ?? 0) + cost(t)) }
    const countries = [...spent].sort((p, q) => q[1] - p[1]).map(([c]) => c)
    const start_on = xs[0]!.occurred_on, end_on = xs.at(-1)!.occurred_on
    // The way there and back (fuel, train to the airport, parking) counts in the stay without moving its dates.
    const way = free.filter((t) => !xs.includes(t) && !claimed.has(t.id) && !t.trip_exclude && isEdge(t.occurred_on, start_on, end_on) && isWayBuy(t, cats) && cost(t) > 0)
    for (const t of way) claimed.add(t.id)
    const ahead = countries.length && end_on > start_on ? booked(rows, places, start_on, new Set(countries), cost, cats, trips).filter((id) => !claimed.has(id)) : []
    for (const id of ahead) claimed.add(id)
    const all = [...xs, ...way].sort((x, y) => x.occurred_on.localeCompare(y.occurred_on))
    return [{ start_on, end_on, countries, legs, ids: all.map((t) => t.id), booked: ahead, count: all.length, minor: all.reduce((s, t) => s + cost(t), 0) }]
  }).reverse()
}

/** "Milan, Alassio & Monaco": the places stayed in longest (up to 3, in order), a country with no known city by its name ("Poronin & Bulgaria"); never a guessed capital. */
export function tripName(legs: readonly Leg[]): string {
  const pick = (key: (l: Leg) => string | null): string[] => {
    const days = new Map<string, number>()
    for (const l of legs) { const k = key(l); if (k) days.set(k, (days.get(k) ?? 0) + daysApart(l.from, l.to) + 1) }
    const top = new Set([...days].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k))
    return [...days.keys()].filter((k) => top.has(k))
  }
  const list = pick((l) => l.city ?? (legs.some((x) => x.country === l.country && x.city) ? null : countryName(l.country)))
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} & ${list.at(-1)}` : list[0] ?? 'Trip abroad'
}

export type PastTrip = { country: string; start_on: string; end_on: string; count: number; minor: number }
/** Earlier stays abroad as the old list shows them (main country only); use findStays for legs, names and bookings. */
export function pastTrips(rows: readonly TripTx[], places: ReadonlyMap<string, PlaceRow>, trips: readonly TripRow[], today: string, cost?: (t: TripTx) => number, cats?: readonly Cat[]): PastTrip[] {
  return findStays(rows, places, trips, today, cost, cats).flatMap((s) => (s.countries[0] ? [{ country: s.countries[0], start_on: s.start_on, end_on: s.end_on, count: s.count, minor: s.minor }] : []))
}

// Country names without relying on Intl.DisplayNames (not in every engine).
const NAMES: Record<string, string> = {
  DK: 'Denmark', SE: 'Sweden', NO: 'Norway', FI: 'Finland', IS: 'Iceland', DE: 'Germany', NL: 'Netherlands', BE: 'Belgium', LU: 'Luxembourg',
  FR: 'France', ES: 'Spain', PT: 'Portugal', IT: 'Italy', GR: 'Greece', AT: 'Austria', CH: 'Switzerland', PL: 'Poland', CZ: 'Czechia',
  SK: 'Slovakia', HU: 'Hungary', SI: 'Slovenia', HR: 'Croatia', RO: 'Romania', BG: 'Bulgaria', UA: 'Ukraine', LT: 'Lithuania', LV: 'Latvia',
  EE: 'Estonia', IE: 'Ireland', GB: 'United Kingdom', US: 'United States', CA: 'Canada', MX: 'Mexico', TR: 'Türkiye', CY: 'Cyprus', MT: 'Malta',
  ME: 'Montenegro', AL: 'Albania', RS: 'Serbia', BA: 'Bosnia and Herzegovina', MK: 'North Macedonia', MD: 'Moldova', GE: 'Georgia',
  AE: 'United Arab Emirates', EG: 'Egypt', MA: 'Morocco', TH: 'Thailand', JP: 'Japan', CN: 'China', KR: 'South Korea', IN: 'India',
  AU: 'Australia', NZ: 'New Zealand', BR: 'Brazil', AR: 'Argentina', ZA: 'South Africa', SG: 'Singapore', ID: 'Indonesia', VN: 'Vietnam',
}
export const countryName = (iso: string | null | undefined): string => (iso ? NAMES[iso] ?? iso : 'Denmark')
/** The flag emoji of an ISO country code. */
export const flag = (iso: string | null | undefined): string => (iso && /^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '')
