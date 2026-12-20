import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useStore, write } from '@/core/data/store';
import { useModel, type Cycle, type Model, type Scope } from '@/core/data/model';
import type { BudgetRow, CategoryRow, TransactionRow } from '@/core/data/types';
import { PARTNER } from '@/core/partner';
import { normalizeMerchantLookupKey } from '@/core/domain/merchant';
import { dayLabel, kr, minorToInput, parseAmount, shortDate, todayYmd } from '@/core/fmt';
import { SharedRing } from '@/ui/aura/SharedRing';
import type { CategoryOption } from '@/core/domain/categories-types';
import { C, F, tint } from './theme';
import { Btn, Disc, Divider, Empty, Field, Icon, List, outcome, Panel, Row, Sec, Seg, Sheet, SheetHero, T, useToast } from './ui';
import { DeleteAsk } from './forms';
import { countryName, flag, isPurchase } from '@/core/domain/trips';
import { dates, useTrips } from '@/screens/TripsKit';
import { DebtSheet, LinkToDebt, debtTitle } from '@/screens/Debts';

/* whose money a row is (two people, two colours) */
type Who = 'none' | 'shared' | 'moved' | 'annain' | 'income' | 'own';
export const whoOf = (t: TransactionRow): Who => t.is_shared_topup ? (t.shared_participant === 'gf' ? 'annain' : 'moved') : t.movement === 'moved' ? 'own' : t.kind === 'income' ? 'income' : t.shared ? 'shared' : 'none';
export const WHO_LABEL: Record<Who, string> = { none: 'Yours', shared: `Shared with ${PARTNER}`, moved: 'Put in the pot', annain: `${PARTNER} put in the pot`, income: 'Money in', own: 'Moved between your accounts' };

/** One transaction row: whose it is, name, category, amount with sign and colour. Shared rows wear the turning ring. */
/** The merchant's logo with its category as a small badge; the plain category disc when the logo fails to load.
 *  Shared rows: the logo shrinks inside the turning ring and the badge moves in with it, so the ring stays whole. */
function LogoDisc({ uri, icon, color, children }: { uri: string; icon: string; color?: string; children?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Disc icon={icon} color={color}>{children}</Disc>;
  return (
    <View style={{ width: 40, height: 40 }}>
      {/* the shared ring goes first, so the logo and the category badge sit on top of it */}
      {children}
      {/* logos are drawn for white pages */}
      <Image source={{ uri }} onError={() => setFailed(true)} accessibilityIgnoresInvertColors style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff' }} />
      <View style={{ position: 'absolute', left: 22, top: 22, width: 24, height: 24, borderRadius: 12, backgroundColor: C.surface2, borderWidth: 2, borderColor: C.surface, alignItems: 'center', justifyContent: 'center' }}>
        {/* the tint sits on an opaque disc, so the white logo never shows through it */}
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: color ? tint(color) : undefined, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={13} color={color ?? C.ink} />
        </View>
      </View>
    </View>
  );
}

export function TxRow({ t, m, onOpen, current, categoryId, scope, personalOnly, showDate, travelId }: { t: TransactionRow; m: Model; onOpen: (t: TransactionRow) => void; current?: boolean; showDate?: boolean; categoryId?: string; scope?: Scope; personalOnly?: boolean; travelId?: string }): React.JSX.Element {
  const { fontScale } = useWindowDimensions();
  if (travelId && !t.trip_id && m.splitsOf.has(t.id)) categoryId = travelId;
  const w = whoOf(t);
  const meta = m.meta[t.category_id ?? ''];
  const foreign = t.currency_code !== 'DKK' ? `, ${kr(t.original_amount_minor, false, t.currency_code)}` : '';
  const pending = t.status === 'pending';
  let icon: string = meta?.icon ?? (t.kind === 'income' ? 'in' : 'other');
  let sub: string, amount: string, color: string = C.ink, small: string | null = pending ? 'Pending' : null;
  let discBg: string | undefined, discInk: string | undefined;
  if (w === 'moved' || w === 'annain' || w === 'own') {
    icon = 'moved'; sub = WHO_LABEL[w]; amount = kr(t.amount_minor); color = C.ink2; small = 'Moved';
    if (w === 'annain') { discBg = C.partner; discInk = C.onPartner; }
  } else if (t.kind === 'income') {
    discInk = meta?.color;
    sub = (meta?.name ?? 'Income') + foreign; amount = `+${kr(t.amount_minor)}`; color = C.in; small = small ?? 'In';
  } else {
    const splits = m.splitsOf.get(t.id);
    const parts = splits?.length && !categoryId && (personalOnly || scope === 'shared')
      ? m.portions(t, scope).filter((p) => p.minor > 0 && (!personalOnly || !p.shared)) : [];
    const id = categoryId ?? (parts.length ? parts[0]!.category_id : t.category_id);
    const category = m.meta[id ?? ''];
    const more = categoryId ? 0 : parts.length ? parts.length - 1 : splits?.length ?? 0;
    sub = (category?.name ?? (categoryId ? 'Uncategorized' : 'No category')) + (more ? ` and ${more} more` : '') + foreign;
    icon = category?.icon ?? 'other';
    discInk = category?.color;
    const part = categoryId ? listSpend(m, t, categoryId, scope, personalOnly)
      : parts.length ? parts.reduce((sum, p) => sum + p.minor, 0) : t.amount_minor;
    amount = kr(part);
    if (part !== t.amount_minor) small = `of ${kr(t.amount_minor)}${pending ? ' · Pending' : ''}`;
  }
  if (t.needs_review) small = small ? `${small}, to check` : 'To check';
  if (!categoryId && m.sharedSome(t) && w !== 'moved' && w !== 'annain' && w !== 'own') {
    const mixed = !t.shared || m.splitsOf.get(t.id)?.some((p) => !p.shared);
    sub = `${mixed ? 'Partly shared' : 'Shared'}, ${sub}`;
  }
  if (showDate) sub = `${shortDate(t.occurred_on)} · ${sub}`;
  const ring = !personalOnly && (w === 'shared' || (scope === 'shared' && m.sharedSome(t))) && !t.is_shared_topup && !m.isTransfer(t.category_id) && !t.counterparty_person_id ? <View style={{ position: 'absolute', left: -5, top: -5 }}><SharedRing size={50} /></View> : null;
  const logo = w === 'moved' || w === 'annain' || w === 'own' || t.counterparty_person_id ? null : m.logoOf(t.name);
  return (
    <Row
      onPress={() => onOpen(t)}
      selected={current} stackEnd={fontScale > 1.35}
      accessibilityLabel={`${t.name}, ${sub}, ${amount}${small ? `, ${small}` : ''}`}
      lead={logo ? <LogoDisc uri={logo} icon={icon} color={discInk}>{ring}</LogoDisc> : <Disc icon={icon} bg={discBg} color={discInk}>{ring}</Disc>}
      title={t.name}
      meta={<T k="meta" numberOfLines={fontScale > 1.35 ? undefined : 2}>{sub}</T>}
      end={<View style={{ alignItems: 'flex-end' }}><Text style={{ fontFamily: F.strong, fontSize: 16, color, fontVariant: ['tabular-nums'] }}>{amount}</Text>{small ? <T k="meta" style={{ fontSize: 11 }}>{small}</T> : null}</View>}
    />
  );
}

export function listSpend(m: Model, t: TransactionRow, categoryId?: string, scope?: Scope, personalOnly = false, travelId?: string): number {
  if (travelId && !t.trip_id) return m.spendingIn(t, travelId, scope);
  if (personalOnly && m.sharedSome(t)) {
    return m.portions(t).reduce((sum, p) => {
      if (p.shared) return sum;
      const matches = !categoryId || (categoryId === 'uncategorized' ? !m.parentOf(p.category_id) : p.category_id === categoryId || m.parentOf(p.category_id)?.id === categoryId);
      return matches ? sum + p.minor : sum;
    }, 0);
  }
  if (categoryId) return m.spendingIn(t, categoryId, scope);
  return scope === 'shared' ? m.portions(t, scope).reduce((sum, p) => sum + p.minor, 0) : m.mine(t);
}

/** Day groups with each day's spending, newest first. */
export function DayList({ rows, m, onOpen, categoryId, scope, personalOnly, travelId }: { rows: TransactionRow[]; m: Model; onOpen: (t: TransactionRow) => void; categoryId?: string; scope?: Scope; personalOnly?: boolean; travelId?: string }): React.JSX.Element {
  const byDay = new Map<string, TransactionRow[]>();
  for (const t of rows) {
    const items = byDay.get(t.occurred_on);
    if (items) items.push(t);
    else byDay.set(t.occurred_on, [t]);
  }
  const days = [...byDay].map(([d, items]) => {
    return { d, items, personal: !categoryId && scope !== 'shared' && items.some(m.sharedSome), tot: items.reduce((a, t) => a + listSpend(m, t, categoryId, scope, personalOnly, travelId), 0) };
  });
  // Each day's spend as a thin bar against a typical heavy day (the 90th percentile), so one rent day doesn't flatten the rest.
  const sorted = days.map((x) => x.tot).filter(Boolean).sort((a, z) => a - z);
  const top = Math.max(1, (sorted[Math.floor(sorted.length * 0.9)] ?? 1) * 1.15);
  const today = todayYmd();
  return (
    <>{days.map(({ d, items, personal, tot }) => (
      <View key={d} style={{ gap: 8, marginTop: 10 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
          <T k="strong" style={{ fontSize: 14, color: d === today ? C.ink : C.ink2 }}>{dayLabel(d)}</T>
          {tot > 0 ? <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.track }}><View style={{ width: `${Math.min(100, (100 * tot) / top)}%`, height: 4, borderRadius: 2, backgroundColor: C.ink3 }} /></View> : <View style={{ flex: 1 }} />}
          {tot ? <T k="num" style={{ fontSize: 14, color: C.ink2 }}>{personal ? 'Yours ' : ''}{kr(tot)}</T> : null}
        </View>
        <List>{items.map((t) => <TxRow key={t.id} t={t} m={m} onOpen={onOpen} categoryId={categoryId} scope={scope} personalOnly={personalOnly} travelId={travelId} />)}</List>
      </View>
    ))}</>
  );
}

export const hhmm = (iso: string): string => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const DAY = 86_400_000;

/** Bank sync health: quiet "Synced 08:12"; amber when old, failing, or the bank consent ends within 14 days. */
export function SyncLine({ onBankScreen = false, compact = false }: { onBankScreen?: boolean; compact?: boolean }): React.JSX.Element | null {
  const { tables, sync, syncing, syncResult, error, reload } = useStore();
  const syncFailed = syncResult === 'failed';
  const router = useRouter();
  if (error) return <Panel style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}><T k="note" style={{ flex: 1, color: C.over }}>{error}</T><Btn kind="link" label="Retry" busy={syncing} onPress={() => void (syncFailed ? sync() : reload())} /></Panel>;
  if (!tables?.bank_accounts.length) return null;
  const account = tables.bank_accounts.find((a) => a.last_error) ?? [...tables.bank_accounts].sort((a, b) => (a.last_synced_at ?? '').localeCompare(b.last_synced_at ?? ''))[0]!;
  const last = account.last_synced_at;
  const age = last ? Date.now() - Date.parse(last) : Infinity;
  const failing = syncFailed || tables.sync_runs[0]?.ok === false || Boolean(account.last_error);
  const ends = tables.bank_connections.map((c) => c.valid_until).sort()[0];
  const consentDays = ends ? Math.floor((Date.parse(ends) - Date.now()) / DAY) : null;
  const renew = consentDays !== null && consentDays < 14;
  const renewal = renew ? consentDays < 0 ? 'Bank access expired' : consentDays === 0 ? 'Bank access ends today' : `Bank access ends in ${consentDays} ${consentDays === 1 ? 'day' : 'days'}` : '';
  const accountLabel = tables.bank_accounts.length > 1 && account.name ? `${account.name} · ` : '';
  const status = syncing ? 'Syncing…'
    : failing ? `${account.last_error ? accountLabel : ''}Couldn’t sync with the bank`
    : last && age > 3 * DAY ? `${accountLabel}Not synced for ${Math.floor(age / DAY)} days${compact ? '' : '. Bank history older than 90 days can’t be fetched later.'}`
    : age > DAY && last ? `${accountLabel}Last synced ${dayLabel(last.slice(0, 10)).toLowerCase()} at ${hhmm(last)}`
    : last ? `Synced ${hhmm(last)}` : `${accountLabel}Not synced yet`;
  const text = !syncing && syncResult === 'recent' ? `${status} · Bank refresh limited to once every 15 minutes` : status;
  const amber = !syncing && (age > DAY || failing);
  if (compact) return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${text}. ${renewal || 'Accounts and sync'}`} onPress={() => router.push('/bank')} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
        <T k="note" style={{ color: amber ? C.ahead : C.ink3 }}>{text}</T>
        {renew ? <T k="note" style={{ color: C.ahead }}>{renewal} · Renew ›</T> : null}
      </Pressable>
      <Btn kind="link" label={failing ? 'Retry sync' : 'Sync now'} busy={syncing} onPress={() => void sync()} />
    </View>
  );
  return (
    <>
      {renew && !onBankScreen ? (
        <Panel style={{ padding: 14, gap: 10 }}>
          <T k="strong" style={{ color: C.ahead }}>{renewal}.</T>
          <T k="note">Renew access to keep syncing transactions.</T>
          <Btn label="Renew" onPress={() => router.push('/bank' as never)} />
        </Panel>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <T k="note" style={{ flex: 1, color: amber ? C.ahead : C.ink3 }}>{text}</T>
        {!syncing ? <Btn kind="link" label={failing ? 'Retry sync' : 'Sync now'} onPress={() => void sync()} /> : <ActivityIndicator color={C.ink3} />}
      </View>
    </>
  );
}

const GATE_IN = FadeIn.duration(260);

/** Renders the screen once data is here; until then a spinner, or one clear error. */
export function Gate({ children }: { children: (m: Model) => ReactNode }) {
  const { status, error, reload } = useStore();
  const m = useModel();
  // content that kept you waiting fades in; content already cached is simply there
  const [waited] = useState(!m);
  if (m) return waited ? <Animated.View entering={GATE_IN} style={{ flex: 1 }}>{children(m)}</Animated.View> : <>{children(m)}</>;
  if (status === 'error') return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 24, gap: 12 }}><T k="sec">Couldn’t load your money</T><T k="note">{error}</T><Btn label="Retry" onPress={() => void reload()} /></View>;
  return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.ink} /></View>;
}

/* the transaction detail and its actions: one sheet for every list */
type Intent = 'cat' | 'split';
type OpenDetail = (t: TransactionRow, intent?: Intent) => void;
const DetailCtx = createContext<OpenDetail>(() => undefined);
export const useDetail = (): OpenDetail => useContext(DetailCtx);
export function DetailProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [selection, setSelection] = useState<{ id: string; intent?: Intent } | null>(null);
  const open = useCallback<OpenDetail>((t, intent) => setSelection({ id: t.id, intent }), []);
  return <DetailCtx.Provider value={open}>{children}{selection ? <Detail {...selection} onClose={() => setSelection(null)} /> : null}</DetailCtx.Provider>;
}

function Detail({ id, intent, onClose }: { id: string; intent?: Intent; onClose: () => void }) {
  const m = useModel();
  const t = m?.tx.find((x) => x.id === id);
  if (!m || !t) return null;
  const editable = !t.is_shared_topup && t.movement !== 'moved' && t.movement !== 'ignore' && t.movement !== 'topup';
  if (intent === 'cat' && editable) return <CategoryPick t={t} m={m} onClose={onClose} />;
  if (intent === 'split' && editable && t.kind === 'expense' && !(t.movement === 'person' && m.isTransfer(t.category_id))) return <PartsSheet t={t} m={m} onClose={onClose} />;
  return <Sheet open onClose={onClose} title={t.is_shared_topup || t.movement === 'moved' ? 'Moved' : t.kind === 'income' ? 'Money in' : 'Expense'}><DetailBody t={t} m={m} onDone={onClose} /></Sheet>;
}

const SOURCE: Record<string, string> = { transfer: 'Money moved', salary: 'Salary', person: 'Person', rule: 'Rule', memory: 'Seen before', mcc: 'Shop type from the bank', ai: 'Suggested', you: 'You', manual: 'Logged by hand' };
type BankText = { creditor_name: string | null; debtor_name: string | null; remittance: string | null; mcc: string | null; bank_code: string | null; booking_date: string | null; status: string };

function BankTextRows({ id }: { id: string }) {
  const [b, setB] = useState<BankText | null | 'err'>(null);
  useEffect(() => {
    let alive = true;
    void supabase.from('bank_transactions').select('creditor_name,debtor_name,remittance,mcc,bank_code,booking_date,status').eq('id', id).maybeSingle()
      .then(({ data, error }) => { if (alive) setB(error || !data ? 'err' : (data as BankText)); });
    return () => { alive = false; };
  }, [id]);
  if (b === 'err') return <T k="note">Couldn’t load the bank’s text.</T>;
  if (!b) return <T k="note">Loading the bank’s text…</T>;
  const rows: [string, string | null][] = [['To', b.creditor_name], ['From', b.debtor_name], ['Text', b.remittance], ['Merchant code', b.mcc], ['Bank code', b.bank_code], ['Booked', b.booking_date ? shortDate(b.booking_date) : b.status === 'PDNG' ? 'Pending' : null]];
  return <Facts rows={rows.filter(([, v]) => v) as [string, string][]} />;
}

/** Label and value pairs. */
export function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <Panel style={{ paddingVertical: 4 }}>
      {rows.map(([k, v], i) => (
        <View key={k + i}>
          {i > 0 ? <Divider /> : null}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingHorizontal: 16, paddingVertical: 12 }}>
            <T k="meta" style={{ fontSize: 15 }}>{k}</T><T style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T>
          </View>
        </View>
      ))}
    </Panel>
  );
}

export { SheetHero };

/** Categories as the Categories screen shows them: each parent in its budget colour, its children indented under it in the same colour. */
export function CategoryTree({ m, options, selected, disabled, onPick }: { m: Model; options: CategoryOption[]; selected: string | null; disabled?: boolean; onPick: (o: CategoryOption) => void }) {
  const groups = [...new Set(options.map((o) => o.parentId))];
  return (
    <List>{groups.flatMap((pid) => {
      const parent = options.find((o) => o.id === pid);
      return [parent, ...options.filter((o) => o.parentId === pid && o.id !== pid)].filter((o): o is CategoryOption => Boolean(o)).map((o) => (
        <Row key={o.id} disabled={disabled} selected={o.id === selected} title={o.name} onPress={() => onPick(o)}
          lead={<View style={{ marginLeft: parent && o.id !== pid ? 24 : 0 }}><Disc icon={o.icon} color={o.color} /></View>}
          end={o.id === selected ? <Icon name="check" strong /> : undefined} />
      ));
    })}</List>
  );
}

function SearchCategories({ m, options, selected, disabled, onPick }: React.ComponentProps<typeof CategoryTree>) {
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = options.filter((o) => words.every((word) => o.searchKey.includes(word)));
  return (
    <>
      <Field label="Find a category" placeholder="Search categories" value={query} onChangeText={setQuery} autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
      {matches.length ? <CategoryTree m={m} options={matches} selected={selected} onPick={onPick} disabled={disabled} /> : <Empty title="No matching categories" />}
    </>
  );
}

function CategoryPick({ t, m, onClose, onSaved = onClose }: { t: TransactionRow; m: Model; onClose: () => void; onSaved?: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [mode, setMode] = useState<'once' | 'always'>('once');
  const [busy, setBusy] = useState(false);
  const key = t.merchant_key ?? normalizeMerchantLookupKey(t.name);
  const income = t.kind === 'income';
  const [error, setError] = useState<string | null>(null);
  const same = m.inbox.filter((x) => x.id !== t.id && x.kind === t.kind && x.merchant_key === key && !x.trip_id && !x.is_shared_topup && !m.linked.has(x.id) && m.parentOf(x.category_id)?.name.toLowerCase() !== 'travel');
  // A pick on a trip, or a Travel category, is about this trip; never make it a rule for home.
  const onTrip = Boolean(t.trip_id);
  // is_salary stays as the sync set it: flipping it on an existing row would start a cycle without its budgets.
  const choose = async (o: { id: string; name: string }): Promise<void> => {
    setBusy(true); setError(null);
    let saved = false;
    try {
      await write(store, ['transactions'], () => supabase.from('transactions').update({ category_id: o.id, needs_review: false, reason_source: 'you', reason: `You chose ${o.name}`, confidence: 1 }).eq('id', t.id));
      saved = true;
      const userId = store.userId;
      const rule = mode === 'always' && !onTrip && m.parentOf(o.id)?.name.toLowerCase() !== 'travel' && userId;
      if (rule) {
        await write(store, ['merchant_category_rules'], () => supabase.from('merchant_category_rules').upsert({ user_id: userId, match_target: 'normalized_merchant', match_type: 'exact', pattern: key, kind: t.kind, canonical_merchant: t.name, category_id: o.id, is_shared_topup: false, is_blocked: false, priority: 300, source: 'manual' }, { onConflict: 'user_id,kind,match_target,match_type,pattern' }));
        if (same.length) await write(store, ['transactions'], () => supabase.from('transactions').update({ category_id: o.id, needs_review: false, reason_source: 'rule', reason: `Your rule: ${t.name}`, confidence: 1 }).in('id', same.map((x) => x.id)).eq('needs_review', true).eq('kind', t.kind).is('trip_id', null));
      }
      toast(rule ? `${t.name} always goes to ${o.name}` : `${t.name} is now in ${o.name}`); onSaved();
    } catch (e) { setError(saved ? 'Category saved. Couldn’t apply the rule to every transaction. Try again.' : e instanceof Error ? e.message : 'Not saved.'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={`Category for ${t.name}`}>
      {onTrip || !key ? null : <Seg value={mode} onChange={setMode} options={[['once', 'Just this one'], ['always', 'Always']]} />}
      {mode === 'always' ? <T k="note" style={{ paddingHorizontal: 4 }}>Applies to future {income ? 'payments from' : 'purchases at'} {t.name}{same.length ? ` and ${same.length} more in the Inbox` : ''}.</T> : null}
      {error ? <T k="note" style={{ color: C.over }}>{error}</T> : null}
      <SearchCategories m={m} disabled={busy} selected={t.category_id} onPick={(o) => void choose({ id: o.id, name: o.name })}
        // Travel is about one trip, so it never becomes an Always rule and is not offered there
        options={m.options.filter((o) => (income ? o.parentName.toLowerCase() === 'income' && o.parentId !== o.id : o.parentName.toLowerCase() !== 'income' && (mode === 'once' || o.parentName.toLowerCase() !== 'travel')))} />
    </Sheet>
  );
}

/** One purchase cut into parts: each part has its own category and is yours or shared. The rest stays on the purchase's category. */
function PartsSheet({ t, m, onClose }: { t: TransactionRow; m: Model; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const parts = m.splitsOf.get(t.id) ?? [];
  const [edit, setEdit] = useState<string | null>(null);
  const editing = parts.find((x) => x.id === edit);
  const used = parts.reduce((a, x) => a + (x.id === edit ? 0 : x.amount_minor), 0);
  const [amount, setAmount] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [whose, setWhose] = useState<'mine' | 'shared'>(t.shared ? 'shared' : 'mine');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = t.amount_minor - used;
  const v = parseAmount(amount);
  const bad = v === null || v <= 0 || v >= left;
  const reset = (): void => { setEdit(null); setAmount(''); setCat(null); setWhose(t.shared ? 'shared' : 'mine'); setError(null); };
  const open = (id: string): void => {
    const x = parts.find((p) => p.id === id);
    if (!x || busy) return;
    setError(null);
    setEdit(id); setAmount(minorToInput(x.amount_minor)); setCat(x.category_id); setWhose(x.shared ? 'shared' : 'mine');
  };
  const run = async (label: string, go: () => PromiseLike<{ error: { message: string } | null }>): Promise<void> => {
    setBusy(true); setError(null);
    try { await write(store, ['transaction_splits'], go); reset(); toast(label); }
    catch (e) { setError(e instanceof Error ? e.message : 'Not saved.'); } finally { setBusy(false); }
  };
  const save = async (): Promise<void> => {
    if (bad || !cat) return;
    const row = { category_id: cat, amount_minor: v, shared: whose === 'shared' };
    await run('Part saved', () => (edit ? supabase.from('transaction_splits').update(row).eq('id', edit) : supabase.from('transaction_splits').insert({ ...row, user_id: store.userId, transaction_id: t.id })));
  };
  const name = (id: string | null): string => m.meta[id ?? '']?.label ?? 'No category';
  const whoseOf = (shared: boolean): string => (shared ? `Shared with ${PARTNER}` : 'Yours');
  return (
    <Sheet open onClose={onClose} title="Split purchase">
      <SheetHero amount={kr(t.amount_minor)} line={t.name} />
      <List>{[
        ...parts.map((x) => <Row key={x.id} selected={x.id === edit} onPress={() => open(x.id)} lead={<Disc icon={m.meta[x.category_id]?.icon ?? 'tag'} color={m.meta[x.category_id]?.color} />} title={name(x.category_id)} meta={whoseOf(x.shared)} end={<T k="num">{kr(x.amount_minor)}</T>} />),
        <Row key="rest" lead={<Disc icon={m.meta[t.category_id ?? '']?.icon ?? 'tag'} color={m.meta[t.category_id ?? '']?.color} />} title={name(t.category_id)} meta={`The rest, ${whoseOf(t.shared).toLowerCase()}`} end={<T k="num">{kr(t.amount_minor - parts.reduce((a, x) => a + x.amount_minor, 0))}</T>} />,
      ]}</List>
      <Sec>{editing ? 'Change this part' : 'Add a part'}</Sec>
      <Field label="Amount" keyboardType="decimal-pad" editable={!busy} value={amount} onChangeText={setAmount} placeholder="300" hint={v && !bad ? `${kr(left - v)} stays in ${name(t.category_id)}.` : undefined} error={amount && v === null ? 'Type an amount, like 1500 or 89,50.' : amount && bad ? `Enter more than zero and less than ${kr(left)}.` : null} />
      <Seg value={whose} onChange={setWhose} options={[['mine', 'Yours'], ['shared', `Shared with ${PARTNER}`]]} />
      {cat ? <List>{[<Row key="c" lead={<Disc icon={m.meta[cat]?.icon ?? 'tag'} color={m.meta[cat]?.color} />} title={name(cat)} meta="Tap to change" onPress={() => setCat(null)} />]}</List>
        : <SearchCategories m={m} selected={cat} onPick={(o) => setCat(o.id)} options={m.options.filter((o) => o.parentName.toLowerCase() !== 'income')} />}
      {error ? <T k="note" style={{ color: C.over }}>{error}</T> : null}
      {cat ? <Btn label={editing ? 'Save' : `Add ${v && !bad ? kr(v) : 'part'}`} disabled={bad} busy={busy} onPress={() => void save()} /> : null}
      {editing ? <Btn kind="ghost" label="Remove this part" disabled={busy} onPress={() => void run('Part removed', () => supabase.from('transaction_splits').delete().eq('id', editing.id))} /> : null}
      {editing ? <Btn kind="link" label="Cancel" onPress={reset} /> : null}
    </Sheet>
  );
}

export function DetailBody({ t, m, onDone }: { t: TransactionRow; m: Model; onDone?: () => void }): React.JSX.Element {
  const store = useStore();
  const toast = useToast();
  const trips = useTrips();
  const [tripError, setTripError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<null | Intent | 'debt' | 'trip'>(null);
  const [raw, setRaw] = useState(false);
  const w = whoOf(t);
  const meta = m.meta[t.category_id ?? ''];
  const act = async (label: string, run: () => PromiseLike<{ error: { message: string } | null }>, close?: boolean, undo?: () => void): Promise<void> => {
    setBusy(true);
    try { await write(store, ['transactions'], run); toast(label, undo); if (close) onDone?.(); } catch (e) { toast(e instanceof Error ? e.message : 'Not saved.', undefined, 'error'); } finally { setBusy(false); }
  };
  const unconfirm = (): void => { write(store, ['transactions'], () => supabase.from('transactions').update({ needs_review: true }).eq('id', t.id)).catch((e: unknown) => toast(e instanceof Error ? e.message : 'Not saved.', undefined, 'error')); };
  const neutral = t.is_shared_topup || t.movement === 'moved' || t.movement === 'ignore';
  // money to or from a person counts as moved, unless it is given a spending category or added to a debt
  const toPerson = t.movement === 'person' && m.isTransfer(t.category_id);
  const splits = m.splitsOf.get(t.id) ?? [];
  const day = dayLabel(t.occurred_on);
  // Where it was bought, its trip (and its usual category when the trip moved it), and its debt.
  const place = m.placeOf(t);
  const where = place && !place.online && place.country_iso ? `${flag(place.country_iso)} ${place.city ? `${place.city}, ` : ''}${countryName(place.country_iso)}` : null;
  const onTrip = t.trip_id;
  const eligible = isPurchase(t) && !m.isTransfer(t.category_id) && !m.linked.has(t.id);
  const trip = onTrip || eligible ? m.tripOf(t) : null;
  const laterTrips = eligible && !onTrip ? m.t.trips.filter((x) => x.start_on > t.occurred_on).sort((a, b) => a.start_on.localeCompare(b.start_on)) : [];
  const linkTrip = async (id: string, name: string): Promise<void> => {
    setTripError(null);
    const error = await trips.link(t.id, id, `Added to ${name}`);
    if (error) setTripError(error);
    else setPick(null);
  };
  const [debtOpen, setDebtOpen] = useState(false);
  const home = (t as { home_category_id?: string | null }).home_category_id;
  const debt = m.linked.has(t.id) ? m.debts.find((d) => d.events.some((e) => e.transaction_id === t.id)) : undefined;
  const facts: [string, string][] = [
    ['Date', `${day}${day.includes(' ') ? '' : `, ${shortDate(t.occurred_on)}`}${t.status === 'pending' ? ', pending' : ''}`],
    ...(meta && !neutral ? [['Category', `${meta.label}${splits.length ? `, ${kr(t.amount_minor - splits.reduce((a, x) => a + x.amount_minor, 0))}` : ''}`] as [string, string]] : []),
    ...splits.map((x) => ['Part', `${m.meta[x.category_id]?.label ?? 'Category'}, ${kr(x.amount_minor)}${x.shared ? `, shared` : ''}`] as [string, string]),
    ...(w === 'income' || w === 'own' ? [] : [['Whose', `${WHO_LABEL[w]}${t.shared && t.paid_by ? `, paid by ${t.paid_by === 'me' ? 'you' : PARTNER}` : ''}`] as [string, string]]),
    ...(m.sharedSome(t) && !neutral ? [['Your share', kr(m.mine(t))] as [string, string]] : []),
    ...(neutral || (toPerson && !debt) ? [['Counts as spending', 'No, it’s money moved'] as [string, string]] : []),
    ...(t.currency_code !== 'DKK' ? [['Paid', kr(t.original_amount_minor, false, t.currency_code)] as [string, string]] : []),
    ...(t.comment ? [['Note', t.comment] as [string, string]] : []),
    ...(where ? [['Where', where] as [string, string]] : []),
    ...(trip && onTrip ? [['Trip', `${flag(trip.country_iso)} ${trip.name}`] as [string, string]] : []),
    ...(home && m.meta[home] ? [['Usually', m.meta[home].label] as [string, string]] : []),
    ...(debt ? [['Debt', debtTitle(debt)] as [string, string], [t.kind === 'income' ? 'Counts as income' : 'Counts as spending', 'No, it’s part of the debt'] as [string, string]] : []),
  ];
  return (
    <>
      <SheetHero amount={t.kind === 'income' ? `+${kr(t.amount_minor)}` : kr(t.amount_minor)} color={t.kind === 'income' ? C.in : undefined} line={t.name} />
      {t.needs_review ? (
        <Panel style={{ padding: 14, gap: 10 }}>
          {t.category_id ? (
            <>
              <T>Best guess: <Text style={{ fontFamily: F.strong }}>{meta?.label ?? 'no category yet'}</Text>. Right?</T>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Btn kind="ghost" label="Change" onPress={() => setPick('cat')} /></View>
                <View style={{ flex: 1 }}><Btn label="Yes" busy={busy} onPress={() => void act('Confirmed', () => supabase.from('transactions').update({ needs_review: false }).eq('id', t.id), true, unconfirm)} /></View>
              </View>
            </>
          ) : (
            <>
              <T>No category yet.</T>
              <Btn label="Pick category" onPress={() => setPick('cat')} />
            </>
          )}
        </Panel>
      ) : null}
      <List>{[
        !neutral && !t.needs_review ? <Row key="c" lead={<Disc icon="tag" />} title="Change category" meta={meta?.label} onPress={() => setPick('cat')} /> : null,
        !neutral && !toPerson && t.kind === 'expense' ? <Row key="s" lead={<Disc icon="split" />} title={splits.length ? 'Change parts' : 'Split into parts'} meta={splits.length ? undefined : `Another category, or shared with ${PARTNER}`} onPress={() => setPick('split')} /> : null,
        trip && onTrip ? <Row key="t" disabled={busy || trips.busy} lead={<Disc icon="plane" />} title={`Remove from ${trip.name}`} meta={`It goes back to ${home && m.meta[home] ? m.meta[home].label : 'its own category'}`}
          onPress={() => void trips.link(t.id, null, 'Left out of the trip').then(trips.say)} /> : null,
        trip && !onTrip ? <Row key="t2" disabled={busy} lead={<Disc icon="plane" />} title={`Count it in ${trip.name}`}
          onPress={() => void act(`Counted in ${trip.name}`, () => supabase.from('transactions').update({ trip_exclude: false, trip_include: true }).eq('id', t.id))} /> : null,
        laterTrips.length ? <Row key="booking" disabled={busy || trips.busy} lead={<Disc icon="plane" />} title={trip ? 'Add to a later trip' : 'Add to trip'} onPress={() => { setTripError(null); setPick('trip'); }} /> : null,
        debt ? <Row key="dd" lead={<Disc icon={debt.kind === 'loan' ? 'loan' : 'owed'} />} title="See the debt" meta={debtTitle(debt)} onPress={() => setDebtOpen(true)} /> : null,
        t.counterparty_person_id && !debt ? <Row key="d" lead={<Disc icon="owed" />} title="Add to a debt" meta="Lent, borrowed or paid back" onPress={() => setPick('debt')} /> : null,
        t.source !== 'bank' && t.kind === 'expense' && !t.is_shared_topup ? (
          <Row key="w" disabled={busy} lead={<Disc icon={t.shared ? 'profile' : 'shared'} />} title={t.shared ? 'Make it yours only' : `Share with ${PARTNER}`}
            onPress={() => void act(t.shared ? 'Now yours only' : `Shared with ${PARTNER}`, () => supabase.from('transactions').update(t.shared ? { shared: false, shared_participant: null, is_shared_topup: false } : { shared: true, shared_participant: 'me' }).eq('id', t.id))} />
        ) : null,
      ].filter(Boolean) as ReactNode[]}</List>
      {t.source === 'bank' && t.shared ? <T k="note">Everything on the joint account is shared.</T> : null}
      <Facts rows={facts} />
      {t.reason || t.reason_source ? (
        <Panel style={{ padding: 16, gap: 4 }}>
          <T k="strong">Why</T>
          {t.reason ? <T>{t.reason}</T> : null}
          <T k="note">{SOURCE[t.reason_source ?? ''] ?? ''}{t.confidence !== null && t.confidence !== undefined && t.reason_source !== 'you' ? `, ${t.confidence >= 0.8 ? 'sure' : 'a best guess'}` : ''}</T>
        </Panel>
      ) : null}
      {t.bank_transaction_id ? (raw ? <BankTextRows id={t.bank_transaction_id} /> : <Btn kind="link" label="Show the bank’s text" onPress={() => setRaw(true)} />) : null}
      {pick === 'cat' ? <CategoryPick t={t} m={m} onClose={() => setPick(null)} onSaved={() => { setPick(null); onDone?.(); }} /> : null}
      {pick === 'split' ? <PartsSheet t={t} m={m} onClose={() => setPick(null)} /> : null}
      {pick === 'trip' ? (
        <Sheet open onClose={() => setPick(null)} title="Add to trip">
          <T k="note">Count this purchase in the trip total. Travel dates stay the same.</T>
          {tripError ? <T k="note" style={{ color: C.over }}>{tripError}</T> : null}
          <List>{laterTrips.map((x) => <Row key={x.id} disabled={trips.busy} lead={<Disc icon="plane" />} title={x.name} meta={dates(x.start_on, x.end_on)} onPress={() => void linkTrip(x.id, x.name)} />)}</List>
        </Sheet>
      ) : null}
      {pick === 'debt' ? <LinkToDebt m={m} t={t} onClose={() => setPick(null)} /> : null}
      {debtOpen && debt ? <DebtSheet m={m} debt={debt} onClose={() => setDebtOpen(false)} /> : null}
    </>
  );
}

/** Sets one category's personal or shared budget for one salary cycle, with notes (**bold** works). Empty or 0 removes it. */
export function BudgetEditor({ cat, cycle, budget, spent, last, onClose, scope = 'personal' }: { cat: CategoryRow; cycle: Cycle; budget?: BudgetRow; spent: number; last: number; onClose: () => void; scope?: Scope }) {
  const table = scope === 'shared' ? 'shared_budgets' : 'budgets';
  const store = useStore();
  const toast = useToast();
  const [amt, setAmt] = useState(budget ? minorToInput(budget.amount_minor) : '');
  const [notes, setNotes] = useState(budget?.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const usual = budget?.usual_minor ?? null;
  const typed = amt.trim() ? parseAmount(amt) : 0;
  const changed = !!typed && (typed !== budget?.amount_minor || usual != null);
  // once = just this cycle: the next cycle starts from the usual amount (0 = no budget then)
  async function save(remove = false, once = false): Promise<void> {
    const minor = remove ? 0 : typed;
    if (minor === null) { setErr('Type an amount, like 1500 or 89,50.'); return; }
    if (!store.userId) return;
    setBusy(true); setErr(null);
    try {
      if (minor === 0) { if (budget) await write(store, [table], () => supabase.from(table).delete().eq('id', budget.id)); }
      else await write(store, [table], () => supabase.from(table).upsert({ user_id: store.userId, category_id: cat.id, salary_cycle_id: cycle.id, amount_minor: minor, usual_minor: once ? usual ?? budget?.amount_minor ?? 0 : changed ? null : usual, notes: notes.trim() || null }, { onConflict: 'user_id,category_id,salary_cycle_id' }));
      const what = scope === 'shared' ? `${cat.name}, shared` : cat.name;
      toast(minor ? `${what}: ${kr(minor, true)} ${once ? 'this cycle only' : changed ? 'from now on' : 'this cycle'}` : `${what} keeps no budget now`);
      onClose();
    } catch (e) {
      outcome(false);
      // until the shared-budgets migration is live, say so instead of a database message
      setErr(e instanceof Error ? (/shared_budgets/.test(e.message) ? 'Shared budgets aren’t switched on in the database yet.' : e.message) : 'Not saved.');
    } finally { setBusy(false); }
  }
  // an empty or 0 amount removes the budget, so it asks first
  const submit = (): void => (typed === 0 && budget ? setAsk(true) : void save());
  return (
    <Sheet open onClose={onClose} title={scope === 'shared' ? `${cat.name} shared budget` : `${cat.name} budget`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <T k="meta">{kr(spent, true)} spent so far</T>
        {last > 0 ? <Btn kind="link" label={`Last cycle ${kr(last, true)}`} onPress={() => { setAmt(minorToInput(last)); setErr(null); }} /> : null}
      </View>
      <Field label="Amount" keyboardType="decimal-pad" autoFocus value={amt} placeholder="0" onChangeText={(v) => { setAmt(v); setErr(null); }} onSubmitEditing={() => changed ? undefined : submit()} error={err} style={{ fontFamily: F.num, fontSize: 34 }} />
      <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" multiline hint="**bold** works" />
      {usual != null && (!changed || typed === budget?.amount_minor) ? <T k="note" style={{ paddingHorizontal: 4 }}>Next cycle: {usual ? kr(usual, true) : 'no budget'}</T> : null}
      {changed ? <View style={{ flexDirection: 'row', gap: 10 }}><View style={{ flex: 1 }}><Btn kind="ghost" label="Just this cycle" disabled={busy} onPress={() => void save(false, true)} /></View><View style={{ flex: 1 }}><Btn label="From now on" busy={busy} onPress={() => void save()} /></View></View>
        : <Btn label="Save" busy={busy} disabled={!amt.trim() && !budget} onPress={submit} />}
      {ask ? <DeleteAsk what={`the ${cat.name} budget for the ${cycle.name} cycle`} busy={busy} onYes={() => void save(true)} onNo={() => setAsk(false)} />
        : budget ? <Btn kind="danger" label="Remove budget" disabled={busy} onPress={() => setAsk(true)} /> : null}
    </Sheet>
  );
}

/** Notes keep **bold**; everything else is plain text. */
export function RichNote({ text }: { text: string }) {
  return <T k="note">{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <Text key={i} style={{ fontFamily: F.strong, color: C.ink2 }}>{part.slice(2, -2)}</Text> : part))}</T>;
}

export { Empty, Sec };
export const Loading = () => <View style={{ padding: 24, alignItems: 'center' }}><ActivityIndicator color={C.ink} /></View>;
