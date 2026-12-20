import { countryName, isPurchase } from '../domain/trips.ts'
import { addDays, parseAmount } from '../fmt.ts'
import type { Model } from './model'
import type { TransactionRow } from './types'

export function normalizeSearch(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ł/g, 'l')
    .replace(/[\s.,;:!?'"’&+|·/\\_()–—-]+/g, ' ').trim()
}

type SearchModel = Pick<Model, 'tx' | 'today' | 'meta' | 'splitsOf' | 'placeOf' | 'linked' | 'isTransfer' | 'current' | 'inCycle' | 'prevOf'> & {
  t: Pick<Model['t'], 'trips' | 'transfer_people'>
}

function travelCategory(m: SearchModel, id: string | null): boolean {
  const cat = m.meta[id ?? '']
  return (cat?.parentName || cat?.name)?.toLowerCase() === 'travel'
}

export function isTravel(m: SearchModel, t: TransactionRow): boolean {
  if (!isPurchase(t) || m.linked.has(t.id) || m.isTransfer(t.category_id)) return false
  if (t.trip_id) return true
  const splits = m.splitsOf.get(t.id) ?? []
  return splits.some((p) => travelCategory(m, p.category_id))
    || (travelCategory(m, t.category_id) && splits.reduce((sum, p) => sum + p.amount_minor, 0) < t.amount_minor)
}

const months = 'january february march april may june july august september october november december'.split(' ')

function dateKeys(date: string): string[] {
  const [year = '', month = '', day = ''] = date.split('-')
  return [date, year, date.slice(0, 7), `${month}.${year}`, `${+month}.${year}`,
    `${day}.${month}`, `${+day}.${+month}`, `${day}.${month}.${year}`, `${+day}.${+month}.${year}`]
}

export function indexTransactions(m: SearchModel): (query: string) => TransactionRow[] {
  const trips = new Map(m.t.trips.map((t) => [t.id, t]))
  const people = new Map(m.t.transfer_people.map((p) => [p.id, p.name]))
  const currencies = new Set(['dkk'])
  const yesterday = addDays(m.today, -1)
  const current = m.inCycle(m.current)
  const last = m.inCycle(m.prevOf(m.current))
  const label = (id: string | null): string => m.meta[id ?? '']?.label ?? 'uncategorized no category'

  const rows = [...m.tx].reverse().map((t) => {
    const trip = trips.get(t.trip_id ?? '')
    const place = m.placeOf(t)
    const country = place?.country_iso ?? t.country_iso
    const splits = m.splitsOf.get(t.id) ?? []
    const topup = t.is_shared_topup || t.movement === 'topup'
    const transfer = topup || t.movement === 'moved' || m.isTransfer(t.category_id) || m.linked.has(t.id)
    const expense = t.kind === 'expense' && !transfer && t.movement !== 'ignore'
    const currency = t.currency_code.toLowerCase()
    currencies.add(currency)
    const text = normalizeSearch([
      t.name, t.comment, people.get(t.counterparty_person_id ?? ''),
      trip?.name, trip && countryName(trip.country_iso), place?.city, country, country && countryName(country),
    ].filter(Boolean).join(' '))
    const tags = ' ' + [
      t.status, t.source, place?.online && 'online', t.is_salary && 'salary payday', t.recurring && 'recurring',
      topup && 'top up topups', transfer && 'transfers moved', t.movement === 'refund' && 'refunds',
      t.kind === 'income' && !transfer && 'income money in', t.needs_review && 'inbox review to check',
      splits.length && 'split parts', t.occurred_on === m.today && 'today', t.occurred_on === yesterday && 'yesterday',
      current(t) && 'this current cycle', last(t) && 'last previous cycle', months[Number(t.occurred_on.slice(5, 7)) - 1],
    ].filter(Boolean).join(' ') + ' '
    const parts = splits.map((p) => ({
      shared: p.shared, travel: travelCategory(m, p.category_id),
      text: normalizeSearch([label(p.category_id), p.note].join(' ')),
    }))
    if (splits.reduce((sum, p) => sum + p.amount_minor, 0) < t.amount_minor || !splits.length) {
      parts.push({
        shared: t.shared && !topup, travel: travelCategory(m, t.category_id),
        text: normalizeSearch([label(t.category_id), t.home_category_id && label(t.home_category_id)].join(' ')),
      })
    }
    return { t, text, tags, parts, topup, expense, currency, travel: isTravel(m, t), dates: dateKeys(t.occurred_on) }
  })

  return (query) => {
    const terms = query.trim().toLowerCase().replace(/(\d)(kr\.?|[a-z]{3})\b/g, '$1 $2').split(/\s+/)
    const numeric = /^[+−-]?\d[\d.,/-]*$/
    const words = new Set(normalizeSearch(terms.filter((term) => !numeric.test(term)).join(' ')).split(' ').filter(Boolean))
    const values = terms.filter((term) => numeric.test(term)).map((term) => {
      const raw = term.replace(/^[+−-]/, '')
      return { raw: raw.replaceAll('/', '.'), minor: parseAmount(raw) }
    })
    const take = (aliases: RegExp): boolean => {
      let found = false
      for (const word of words) if (aliases.test(word)) { words.delete(word); found = true }
      return found
    }
    take(/^transactions?$/)
    const owned = take(/^(personal|mine|my|your|yours|own|private)$/)
    const joint = take(/^(shared|joint|our|ours)$/)
    const travel = take(/^(travel|trips?|holiday|vacation)$/)
    const expense = take(/^(expenses?|spend|spending|purchases?)$/)
    const currency = values.length && take(/^(kr|kroner)$/) ? 'dkk' : [...words].find((word) => currencies.has(word))
    if (currency) words.delete(currency)
    const rest = [...words]
    const hasMonth = rest.some((word) => word.length >= 3 && months.some((name) => name.startsWith(word)))
    const matches = (text: string, word: string): boolean => word.length > 2 ? text.includes(word) : text.startsWith(word) || text.includes(' ' + word)

    return rows.filter(({ t, text, tags, parts, topup, expense: spend, travel: away, currency: original, dates }) => {
      if ((expense && !spend) || (travel && !away) || (currency && currency !== 'dkk' && currency !== original)) return false
      if (joint && !parts.some((p) => p.shared)) return false
      if (owned && (topup || !parts.some((p) => !p.shared))) return false
      if (travel && !t.trip_id && owned !== joint && !parts.some((p) => p.travel && p.shared === joint)) return false
      if (!values.every(({ raw, minor }) => {
        if (hasMonth && /^\d{1,2}$/.test(raw)) return Number(t.occurred_on.slice(-2)) === Number(raw)
        if ((!currency || values.length > 1) && dates.includes(raw)) return true
        if (!currency && text.includes(raw) && text.split(' ').includes(raw)) return true
        return ((!currency || currency === 'dkk') && minor === t.amount_minor)
          || ((!currency || currency === original) && minor === t.original_amount_minor)
      })) return false
      return rest.every((word) => matches(text, word)
        || tags.includes(word.length > 2 ? word : ' ' + word + ' ')
        || parts.some((p) => (joint === owned || p.shared === joint) && matches(p.text, word)))
    }).map(({ t }) => t)
  }
}
