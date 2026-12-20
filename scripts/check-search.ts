import assert from 'node:assert/strict'
import { indexTransactions, isTravel, normalizeSearch } from '../src/core/data/search.ts'
import type { Cycle } from '../src/core/data/model.ts'
import type { TransactionRow } from '../src/core/data/types.ts'

const today = '2026-12-20'
const cycle = (startOn: string, endOnExclusive: string | null): Cycle => ({
  id: startOn, startOn, endOnExclusive, endInclusive: endOnExclusive ?? today, name: '', label: '', real: true,
})
const category = (name: string, parentName = '') => ({ name, parentName, label: [parentName, name].join(' '), icon: '', color: '' })
const row = (id: string, date: string, extra: Partial<TransactionRow> = {}): TransactionRow => ({
  id, name: 'Cafe', user_id: 'u', kind: 'expense', amount_minor: 3500, original_amount_minor: 3500, converted_amount_minor: 3500,
  currency_code: 'DKK', fx_rate: 1, occurred_on: date, comment: null, country_iso: null, category_id: 'coffee',
  shared: false, shared_participant: null, recurring: false, is_salary: false, is_shared_topup: false,
  source: 'bank', status: 'booked', movement: 'spend', created_at: '', updated_at: '', ...extra,
})

const advance = row('ticket', '2026-12-18', {
  name: 'Zatoka Bałtycka', amount_minor: 24325, original_amount_minor: 10000, currency_code: 'PLN',
  trip_id: 'trip', status: 'pending', category_id: 'museum', comment: 'City pass',
})
const split = row('split', '2026-12-19', { name: 'Bageri', needs_review: true })
const hotel = row('hotel', today, { category_id: 'stay', shared: true })
const model: Parameters<typeof indexTransactions>[0] = {
  today, current: cycle('2026-11-27', null), prevOf: () => cycle('2026-10-29', '2026-11-27'),
  inCycle: (c) => (t) => !!c && t.occurred_on >= c.startOn && (!c.endOnExclusive || t.occurred_on < c.endOnExclusive),
  isTransfer: (id) => id === 'transfers', linked: new Set<string>(),
  t: {
    trips: [{ id: 'trip', name: 'Gdańsk', country_iso: 'PL', user_id: 'u', start_on: '2026-12-27', end_on: '2026-12-30', created_at: '' }],
    transfer_people: [],
  },
  meta: {
    stay: category('Stay', 'Travel'), coffee: category('Coffee'), museum: category('Museum', 'Travel'),
    groceries: category('Groceries', 'Food'), transport: category('Transport', 'Travel'),
  },
  placeOf: (t) => t.id === 'ticket' ? { city: 'Kraków', lat: null, lng: null, country_iso: null, online: false, key: 'ticket' } : null,
  splitsOf: new Map([['split', [
    { id: 's1', user_id: 'u', transaction_id: 'split', amount_minor: 1500, shared: true, category_id: 'groceries', note: 'Rye bread', created_at: '' },
    { id: 's2', user_id: 'u', transaction_id: 'split', amount_minor: 1200, shared: false, category_id: 'transport', note: null, created_at: '' },
  ]]]),
  tx: [
    row('paid', '2026-11-24', { is_salary: true, kind: 'income', movement: 'income', category_id: null }),
    row('fund', '2026-11-27', { movement: 'topup', is_shared_topup: true, category_id: 'transfers' }),
    row('refund', '2026-11-28', { kind: 'income', movement: 'refund' }),
    { ...advance, home_category_id: 'coffee' }, split, hotel,
    row('local', today, { trip_exclude: true, name: 'Øster Kaffe', comment: '7-Eleven', amount_minor: 10000, original_amount_minor: 10000 }),
  ],
}
const search = indexTransactions(model)
const check = (query: string, ...expected: string[]): void => assert.deepEqual(search(query).map((t) => t.id), expected, query)

assert.equal(normalizeSearch('  ŁÓDŹ | Århus/Ærø  '), 'lodz arhus aero')
assert.ok(isTravel(model, { ...advance, category_id: 'coffee' }))
assert.ok(!isTravel(model, { ...advance, trip_id: null, category_id: 'coffee' }))
assert.ok(isTravel(model, split))
assert.equal(indexTransactions({ ...model, tx: [] })('').length, 0)
check('  ', 'local', 'hotel', 'split', 'ticket', 'refund', 'fund', 'paid')
check('travel expenses', 'hotel', 'split', 'ticket')
check('joint travel', 'hotel')
check('personal travel', 'split', 'ticket')
check('shared groceries yesterday', 'split')
check('my groceries')
check('shared coffee')
check('bread split', 'split')
check('Food inbox', 'split')
check('Poland pending', 'ticket')
check('travel transactions', 'hotel', 'split', 'ticket')
check('your purchases', 'local', 'split', 'ticket')
check('to check', 'split')
check('kr', 'ticket')
check('18.12 100 PLN', 'ticket')
check('trip Gdańsk', 'ticket')
check('krakow coffee', 'ticket')
check('Baltycka pass', 'ticket')
check('za', 'ticket')
check('øster', 'local')
check('100 PLN', 'ticket')
check('100 kr.', 'local')
check('−100 kr.', 'local')
check('7-Eleven', 'local')
check('243,25', 'ticket')
check('243.25DKK', 'ticket')
check('243,25 PLN')
check('10')
check('24.11', 'paid')
check('24/11/2026', 'paid')
check('2026-11', 'refund', 'fund', 'paid')
check('18 Dec', 'ticket')
check('today', 'local', 'hotel')
check('salary last cycle', 'paid')
check('this cycle expenses', 'local', 'hotel', 'split', 'ticket')
check('transfers', 'fund')
check('top-ups', 'fund')
check('refunds', 'refund')
check('nothing matches')
console.log('search ok')
