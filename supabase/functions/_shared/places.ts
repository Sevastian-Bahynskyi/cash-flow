// Merchant places: after each sync the model says where each new merchant is (country, city, city centre),
// for trips and the spending map. Never blocks a sync: a merchant the model skipped is asked again next time;
// one it could not place is saved with nulls and not asked again.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { callModel, scrubber } from "./classify/ai.ts";
import { loadContext } from "./classify/context.ts";

// The model reasons per row: 12 rows of shops abroad ran out of tokens and came back empty, so few rows, several calls at once.
const BATCH = 4;
const PARALLEL = 6;
const ISO2 = /^[A-Z]{2}$/;
// Money between people and own accounts has no place.
const NO_SHOP = new Set(["moved", "topup", "person", "ignore"]);

/** The key the app looks places up by. Keep in step with src/core/domain/trips.ts placeKey. */
export const placeKey = (t: { place_key?: string | null; merchant_key: string | null; name: string }): string => (t.place_key || t.merchant_key || t.name).trim().toLowerCase();
/** A bank row's branch text, e.g. "lidl198arhushasle" or "mercadona cl del garbi". */
export const branchKey = (b: { remittance: string | null; creditor_name: string | null }): string | null => {
  const k = (b.remittance || b.creditor_name || "").trim().toLowerCase().replace(/\s+/g, " ");
  return k || null;
};

type Tx = { id: string; bank_transaction_id: string | null; place_key: string | null; name: string; merchant_key: string | null; country_iso: string | null; currency_code: string; category_id: string | null; movement: string | null; counterparty_person_id: string | null; is_salary: boolean; is_shared_topup: boolean };
type Merchant = { key: string; name: string; bank: string | null; mcc: string | null; currencies: Set<string>; country: string | null; category: string | null; n: number };
/** chain: a brand name with no branch city in the text, so its city is a guess (or null), not evidence. */
export type Place = { country_iso: string | null; city: string | null; lat: number | null; lng: number | null; online: boolean; chain: boolean };

const prompt = (rows: Merchant[]): string => [
  "Each row is a card payment merchant from a personal bank account of someone who lives in Aarhus, Denmark and travels abroad: row | name | bank text | card merchant code | foreign currency paid in | country noted by the owner | category.",
  "Say where the merchant is: ISO 3166-1 alpha-2 country, the city, and that city's centre as lat/lng. Only say what the name or bank text shows. Never invent a city: no capital, no famous city, no home city, no guess from the country.",
  "Online shops, apps, subscriptions and web services (Spotify, Apple, Zalando, Wolt, Temu, Claude): online true, chain false, country/city/lat/lng null.",
  "Scooters, bikes and cars rented in an app (Lime, Voi, Tier, Bolt rides, CityBee, GreenMobility) are used in a street, not online: online false, chain true, city from the text only.",
  "Text that names a city, town or branch as the shop's location: that place, chain false. 'Rema 1000 Tilst' is Tilst, 'lidl198arhushasle' is Lidl in Aarhus, 'Pizza Kebab Alassio' is Alassio, 'High Tower In Milan' is Milan, 'METRO BARCELONA' is Barcelona, 'IBIS LYON CENTRE' is Lyon. A shop named after a place it is not in is no location ('Terrazza Ravello', 'Pizzeria Napoli', 'Cafe Paris' can be anywhere): city null.",
  "A one-of-a-kind place has one location: a landmark, museum, theme park or airport ('Louvre' is Paris, 'Sagrada Familia' is Barcelona, 'Legoland Billund' is Billund).",
  "The country can show without a city: the language of the words (Estonian 'pood', 'kauplus'; Lithuanian 'parduotuve'; Spanish 'CL' street, 'S.L.'; Italian 'ristorante', 'SRL'; Polish 'ul.', 'sp. z o.o.'; Bulgarian 'OOD'; Turkish 'A.S.', 'turizm'), a web domain's country ending ('.lt' is LT, '.ee' is EE), a street address. Danish words or a Danish address: DK. Then give the country, city/lat/lng null.",
  "Judge each row alone: never take a city or country from another row in this list.",
  "A chain or brand name with no branch city in the text: chain true, city/lat/lng null. Give the country only when the brand exists in one country (Mercadona: ES, ÖBB: AT); a brand in many countries gets country null (Carrefour, McDonald's, Primark, Lidl, Lime, Burger King, Starbucks, Zara, Mix Markt). Chains are chains in any size: Fradiavolo is an Italian pizza chain (IT), Fleggaard is a border shop chain in Germany (DE), never Danish.",
  "Danish-only chains with no branch city (Netto, Rema 1000, Føtex, Bilka, DSB, 7-Eleven DK): country DK, city Aarhus with Aarhus's lat/lng, chain true.",
  "Kroner says nothing about where a shop is (the bank books card payments abroad in kroner too), so only a foreign currency is shown. A foreign currency, the card merchant code and the owner's country are hints only: they may help choose a country but never give a city. A foreign currency is never Denmark. When the text shows no country, every field null, chain false, online false: never default to Denmark or Aarhus.",
  'Return strict JSON only: {"results":[{"key":"the row number","country":"IT","city":"Alassio","lat":44.01,"lng":8.17,"online":false,"chain":false}]}',
  `Rows:\n${rows.map((m, i) => `${i} | ${m.name} | ${m.bank ?? "-"} | ${m.mcc ?? "-"} | ${[...m.currencies].filter((c) => c !== "DKK").join(", ") || "-"} | ${m.country ?? "-"} | ${m.category ?? "-"}`).join("\n")}`,
].join("\n\n");

const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").replace(/aa/g, "a");
/** The text names the city ("lidl198arhushasle" names Aarhus, "Milano Gae Aulenti" names Milan). */
export const namesCity = (text: string, city: string): boolean => norm(text).includes(norm(city).slice(0, 5));
/**
 * The model's chain flag, made safe: a key other keys start with ("rema 1000" of "rema 1000 tilst") is a brand,
 * and a city the text does not name is a guess (Primark -> Kiel), except the owner's home as a local default.
 */
export const isChain = (p: Place, key: string, text: string, keys: readonly string[]): boolean => {
  if (p.online) return false;
  const k = norm(key);
  const brand = k.length >= 3 && keys.some((o) => o !== key && norm(o).startsWith(k) && norm(o) !== k);
  return p.chain || brand || (p.city !== null && p.city !== "Aarhus" && !namesCity(text, p.city));
};

const num = (v: unknown, lim: number): number | null => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? Math.round(v * 1e4) / 1e4 : null);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Places the model gave, by row number; rows it skipped are absent (retried next sync). */
export const parsePlaces = (raw: string | null, keys: ReadonlySet<string>): Map<string, Place> => {
  const out = new Map<string, Place>();
  const match = raw?.match(/\{[\s\S]*\}/);
  if (!match) return out;
  try {
    const parsed = JSON.parse(match[0]) as { results?: Record<string, unknown>[] };
    for (const r of parsed.results ?? []) {
      const k = typeof r.key === "number" ? String(r.key) : r.key;
      if (typeof k !== "string" || !keys.has(k)) continue;
      const online = r.online === true;
      const country = typeof r.country === "string" && ISO2.test(r.country.toUpperCase()) ? r.country.toUpperCase() : null;
      const lat = num(r.lat, 90), lng = num(r.lng, 180);
      const city = online ? null : text(r.city, 80);
      // Coordinates only for a named city: a country alone is not a place on the map.
      const located = country !== null && city !== null && lat !== null && lng !== null;
      out.set(k, { online, chain: !online && r.chain === true, country_iso: online ? null : country, city: located ? city : null, lat: located ? lat : null, lng: located ? lng : null });
    }
  } catch (error) {
    console.warn("[places] unparseable model output", error instanceof Error ? error.message : String(error));
  }
  return out;
};

const all = async <T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> => {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
};

/** Places a user's merchants that have no place row yet (or are in `redo`), most used first. */
export async function fillPlaces(db: SupabaseClient, userId: string, limit = 75, key = Deno.env.get("OPENROUTER_API_KEY"), redo: ReadonlySet<string> = new Set()): Promise<{ checked: number; placed: number }> {
  if (!key) return { checked: 0, placed: 0 };
  const [seen, txs, ctx] = await Promise.all([
    all<{ key: string }>((a, b) => db.from("merchant_places").select("key").eq("user_id", userId).order("key").range(a, b)),
    all<Tx>((a, b) => db.from("transactions").select("id,bank_transaction_id,place_key,name,merchant_key,country_iso,currency_code,category_id,movement,counterparty_person_id,is_salary,is_shared_topup")
      .eq("user_id", userId).eq("kind", "expense").neq("status", "void").order("id").range(a, b)),
    loadContext(db, userId),
  ]);
  const done = new Set(seen.map((r) => r.key).filter((k) => !redo.has(k)));
  // Bank rows get their branch's text as place key once, so two shops of one chain are placed apart.
  const bank = new Map<string, { remittance: string | null; creditor_name: string | null; mcc: string | null }>();
  const ids = txs.filter((t) => t.bank_transaction_id).map((t) => t.bank_transaction_id!);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("bank_transactions").select("id,remittance,creditor_name,mcc").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const b of data ?? []) bank.set(b.id as string, b as { remittance: string | null; creditor_name: string | null; mcc: string | null });
  }
  const fresh = new Map<string, string[]>();
  for (const t of txs) {
    const b = t.bank_transaction_id ? bank.get(t.bank_transaction_id) : undefined;
    const k = b && !t.place_key ? branchKey(b) : null;
    if (!k) continue;
    t.place_key = k;
    fresh.set(k, [...(fresh.get(k) ?? []), t.id]);
  }
  for (const [k, rowIds] of fresh) {
    for (let i = 0; i < rowIds.length; i += 200) {
      const { error } = await db.from("transactions").update({ place_key: k }).in("id", rowIds.slice(i, i + 200));
      if (error) console.error("[places] place key not saved", error.message);
    }
  }
  const scrub = scrubber(ctx);
  const catName = new Map(ctx.categories.map((c) => [c.id, c.name]));
  const merchants = new Map<string, Merchant>();
  for (const t of txs) {
    const k = placeKey(t);
    if (!k || done.has(k) || t.is_salary || t.is_shared_topup || t.counterparty_person_id || NO_SHOP.has(t.movement ?? "")) continue;
    const b = t.bank_transaction_id ? bank.get(t.bank_transaction_id) : undefined;
    const m = merchants.get(k) ?? { key: k, name: t.name.trim(), bank: b ? [b.creditor_name, b.remittance].filter(Boolean).join(" / ") : t.merchant_key, mcc: b?.mcc ?? null, currencies: new Set<string>(), country: t.country_iso, category: catName.get(t.category_id ?? "") ?? null, n: 0 };
    m.n += 1;
    m.currencies.add(t.currency_code);
    merchants.set(k, m);
  }
  const todo = [...merchants.values()].sort((a, b) => b.n - a.n).slice(0, limit);
  const keys = [...new Set([...seen.map((r) => r.key), ...merchants.keys()])];

  let placed = 0;
  const batches = Array.from({ length: Math.ceil(todo.length / BATCH) }, (_, i) => todo.slice(i * BATCH, (i + 1) * BATCH));
  const one = async (batch: Merchant[]): Promise<void> => {
    let raw: string | null = null;
    try {
      // Rows go by number, with names of people the owner knows scrubbed.
      raw = await callModel(key, prompt(batch.map((m) => ({ ...m, name: scrub(m.name), bank: scrub(m.bank) }))));
    } catch (error) {
      console.error("[places] model error", error instanceof Error ? error.message : String(error));
    }
    const places = parsePlaces(raw, new Set(batch.map((_, n) => String(n))));
    if (places.size < batch.length) console.warn("[places] model skipped rows", batch.length - places.size);
    // Rows the model skipped get one try each, alone (together they can overrun again every sync).
    if (places.size < batch.length && batch.length > 1) await Promise.all(batch.filter((_, n) => !places.has(String(n))).map((m) => one([m])));
    const rows = batch.flatMap((m, n) => {
      const p = places.get(String(n));
      if (!p) return [];
      if (p.lat !== null) placed += 1;
      return [{ user_id: userId, key: m.key, ...p, chain: isChain(p, m.key, `${m.key} ${m.name} ${m.bank ?? ""}`, keys), checked_at: new Date().toISOString() }];
    });
    if (rows.length) {
      const { error } = await db.from("merchant_places").upsert(rows, { onConflict: "user_id,key" });
      if (error) console.error("[places] save failed", error.message);
    }
  };
  for (let i = 0; i < batches.length; i += PARALLEL) await Promise.all(batches.slice(i, i + PARALLEL).map(one));
  return { checked: todo.length, placed };
}
