// Self-check for category icons: node scripts/check-icons.ts
// Reads the tables as text because importing lucide pulls in react-native.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const map = readFileSync('src/ui/kit/iconMap.ts', 'utf8');
const table = (n: string): Record<string, string> => JSON.parse(map.match(new RegExp(`const ${n}: Record<string, string> = (\\{.*\\});`))?.[1] ?? '{}');
const LEGACY = table('LEGACY');
const ALIAS = table('ALIAS');
const ICONS = Object.fromEntries([...(map.match(/const ICONS[^{]*\{([\s\S]*?)\n\};/)?.[1] ?? '').matchAll(/^\s+(\w+): (\w+),$/gm)].map((m) => [m[1], m[2]]));
for (const m of map.matchAll(/^import (\w+) from 'lucide-react-native\/icons\/([a-z0-9-]+)';$/gm)) assert.ok(existsSync(`node_modules/lucide-react-native/dist/esm/icons/${m[2]}.mjs`), m[2]);

// Same lookup as iconFor.
const glyph = (name: string): string => {
  const legacy = LEGACY[name] ?? name;
  return ICONS[ALIAS[legacy] ?? legacy] ?? 'LayoutGrid';
};

const stored = ['file-invoice-dollar', 'file-document-outline', 'briefcase', 'stethoscope', 'film', 'account-heart-outline', 'heart-outline', 'baby-face-outline', 'paw', 'silverware-fork-knife', 'coffee-outline', 'cart-outline', 'storefront-outline', 'gift', 'heart-pulse', 'cash-plus', 'school-outline', 'gift-outline', 'laptop', 'airplane', 'chart-line', 'account-cash-outline', 'cash-refund', 'briefcase-outline', 'dots-grid', 'house', 'piggy-bank', 'bag-shopping', 'dumbbell', 'swap-horizontal', 'brand:mobilepay', 'bank-transfer', 'car-side', 'plane-departure', 'champagne-glasses', 'utensils', 'train'];
const sql = readdirSync('supabase/migrations').filter((f) => f.endsWith('_category_icons.sql')).map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
const migrated = [...sql.matchAll(/set icon = '([\w-]+)'|\('[^']+', '[^']+', '([\w-]+)'\)/g)].map((m) => m[1] ?? m[2] ?? '');
const pickable = (readFileSync('src/ui/kit/forms.tsx', 'utf8').match(/const PICKABLE = \[([\s\S]*?)\];/)?.[1] ?? '').match(/'[\w-]+'/g)?.map((s) => s.slice(1, -1)) ?? [];

assert.ok(migrated.length >= 20 && pickable.length >= 120, `${migrated.length} migrated, ${pickable.length} pickable`);
assert.equal(new Set(pickable).size, pickable.length, 'duplicate pickable key');
for (const name of [...stored, ...migrated, ...pickable]) if (name !== 'other') assert.notEqual(glyph(name), 'LayoutGrid', name);
assert.equal(glyph('briefcase'), 'Briefcase');
assert.equal(glyph('car-side'), 'Car');
assert.equal(glyph('plane-departure'), 'PlaneTakeoff');
console.log(`ok: ${stored.length} stored, ${migrated.length} migrated, ${pickable.length} pickable, ${Object.keys(ICONS).length} glyph keys`);
