import type { Cycle, Model } from '@/core/data/model';
import { budgetState, goneShare } from '@/core/domain/budget-state';
import { kr, shortDate } from '@/core/fmt';
import type { AuraPage } from '@/ui/aura/AuraPager';

// What can be saved: the salary minus what is spent and the room still left in budgets (a budget will be used up).
// A finished cycle has no room left: it is simply what was saved.
export function toSave(m: Model, c: Cycle, b = m.budgetsOf(c)): { salary: number; spent: number; room: number; minor: number; closed: boolean } {
  const closed = Boolean(c.endOnExclusive && c.endOnExclusive <= m.today);
  const room = closed ? 0 : b.list.reduce((s, x) => s + Math.max(0, x.left), 0);
  return { salary: b.salary, spent: b.allMine, room, minor: b.salary - b.allMine - room, closed };
}

/** The Savings row's sub: what is left to save, or what was saved once the cycle closed. */
export function saveLine(s: ReturnType<typeof toSave>): string {
  if (s.minor < 0) return `${kr(-s.minor, true)} over`;
  return s.closed ? `Saved ${kr(s.minor, true)}` : `${kr(s.minor, true)} to save`;
}

export function auraPages(m: Model): { pages: AuraPage[]; currentIndex: number } {
  const current = m.current;
  if (!current) return { pages: [], currentIndex: 0 };

  const cycles = m.cycles.slice(0, m.cycles.indexOf(current) + 1);
  const summary = (cycle: Cycle): AuraPage => {
    const b = m.budgetsOf(cycle);
    const active = cycle.id === current.id;
    const dates = `${shortDate(cycle.startOn)} – ${shortDate(cycle.endInclusive)}`;
    const toPayday = `${m.daysLeft} ${m.daysLeft === 1 ? 'day' : 'days'} to payday`;
    const warning = b.list.length ? budgetState(b.used, b.total, goneShare(m, cycle)) : 'none';
    const mood = (amount: number): AuraPage['mood'] => amount < 0 ? 'over' : active && warning === 'ahead' ? 'ahead' : 'calm';
    if (cycle.real && b.salary > 0) {
      const s = toSave(m, cycle, b);
      const amount = active ? s.minor : s.salary - s.spent;
      return {
        key: cycle.id,
        navigationLabel: `${cycle.name} cycle`,
        mood: mood(amount),
        label: active ? 'To save this cycle' : `${cycle.name} cycle`,
        amountMinor: amount,
        // salary minus spending, where spending counts what budgets still allow, so the line adds up to the number
        line: active ? `${kr(s.salary, true)} salary − ${kr(s.spent + s.room, true)} spending` : amount < 0 ? 'Over' : 'Saved',
        subline: active ? (s.room ? `${kr(s.room, true)} of it still in budgets · ${toPayday}` : toPayday) : dates,
      };
    }
    const balance = b.list.length ? b.left : b.income - b.allMine;
    return {
      key: cycle.id,
      navigationLabel: `${cycle.name} cycle`,
      mood: mood(balance),
      label: !active ? `${cycle.name} cycle` : b.list.length ? 'Left in budgets' : 'Left this cycle',
      amountMinor: balance,
      line: b.list.length
        ? (balance < 0 ? 'Over budget' : active ? toPayday : 'Left at cycle close')
        : (active && cycle.real ? toPayday : active ? 'Income minus spending' : 'Cycle closed'),
      subline: dates,
    };
  };

  const b = m.budgetsOf(current);
  const share = goneShare(m, current);
  const ahead = b.list.filter((item) => budgetState(item.spent, item.amount, share) === 'ahead').length;
  const over = b.list.filter((item) => item.left < 0).length;
  const warnings = [over ? `${over} over budget` : '', ahead ? `${ahead} going fast` : ''].filter(Boolean);
  const budget: AuraPage = {
    key: 'budget-status',
    mood: over ? 'over' : ahead ? 'ahead' : 'calm',
    label: 'Spent in budgets',
    amountMinor: b.used,
    line: b.list.length ? `of ${kr(b.total, true)}` : 'No budgets this cycle',
    subline: warnings.length ? warnings.join(', ') : b.list.length ? 'On pace' : undefined,
    bars: b.total ? [{ label: 'Spent', share: b.used / b.total }, { label: 'Days gone', share }] : undefined,
  };
  return { pages: [...cycles.map(summary), budget], currentIndex: cycles.length - 1 };
}
