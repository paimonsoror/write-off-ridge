import type { DamageState } from '../shared/contract.ts';

export type SectionId = 'front' | 'rear' | 'roof' | 'sides' | 'wheels';

export interface BreakdownRow {
  id: SectionId;
  label: string;
  /** Totaled-% points, already rounded to one decimal. */
  points: number;
}

export interface Breakdown {
  /** Rounded to one decimal; always equals the sum of `rows`. */
  total: number;
  rows: BreakdownRow[];
}

type DamageFigures = Pick<DamageState, 'totaledPercent' | 'zones' | 'isWrecked'>;

const LABELS: Readonly<Record<SectionId, string>> = {
  front: 'Front',
  rear: 'Rear',
  roof: 'Roof',
  sides: 'Sides',
  // Wheels as well, but a car on its roof has mostly had its belly hit.
  wheels: 'Underside',
};

const RIDE_LABELS: Readonly<Record<SectionId, string>> = { ...LABELS, roof: 'Bars, seat' };

/** Totaled % in tenths. A car that is still running never shows 100.0. */
export function shownTenths(totaledPercent: number, isWrecked: boolean): number {
  const tenths = Math.round(Math.min(100, Math.max(0, totaledPercent)) * 10);
  return isWrecked ? tenths : Math.min(999, tenths);
}

/** Largest-remainder rounding, so the sections add up to the total exactly as displayed. */
export function splitBreakdown(damage: DamageFigures, hasRoof = true): Breakdown {
  const labels = hasRoof ? LABELS : RIDE_LABELS;
  const { zones } = damage;
  const raw: Record<SectionId, number> = {
    front: zones.front,
    rear: zones.rear,
    roof: zones.roof,
    sides: zones.left + zones.right,
    wheels: zones.wheels,
  };
  const ids = Object.keys(raw) as SectionId[];
  const target = shownTenths(damage.totaledPercent, damage.isWrecked);
  const sum = ids.reduce((total, id) => total + Math.max(0, raw[id]), 0);
  const scale = sum > 0 ? target / sum : 0;

  const parts = ids.map((id) => {
    const exact = Math.max(0, raw[id]) * scale;
    const floor = Math.floor(exact + 1e-9);
    return { id, tenths: floor, remainder: exact - floor };
  });
  let left = sum > 0 ? target - parts.reduce((total, part) => total + part.tenths, 0) : 0;
  for (const part of [...parts].sort((a, b) => b.remainder - a.remainder)) {
    if (left <= 0) break;
    part.tenths += 1;
    left -= 1;
  }
  return {
    total: target / 10,
    rows: parts.map(({ id, tenths }) => ({ id, label: labels[id], points: tenths / 10 })),
  };
}
