export interface NameplateViewport {
  width: number;
  height: number;
  insetTop?: number;
  insetBottom?: number;
}

export interface NameplateCandidate {
  id: string;
  /** Centre x of the nameplate box in screen pixels. */
  x: number;
  /** Top edge of the nameplate box in screen pixels. */
  y: number;
  width: number;
  height: number;
  /** Higher priority is placed first. */
  priority: number;
  /** Selected plates stay visible even when every shifted slot is taken. */
  alwaysVisible?: boolean;
}

export interface NameplatePlacement {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface NameplateLayoutOptions {
  /** Maximum number of labelHeight downward shifts before a low-priority plate hides. */
  maxShift?: number;
}

export const NAMEPLATE_MAX_SHIFT = 3;

export const NAMEPLATE_PRIORITY = {
  selected: 2,
  flagship: 1,
  other: 0,
} as const;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function boxesOverlap(a: NameplateCandidate, b: NameplateCandidate): boolean {
  const aLeft = a.x - a.width * 0.5;
  const aRight = a.x + a.width * 0.5;
  const bLeft = b.x - b.width * 0.5;
  const bRight = b.x + b.width * 0.5;
  return aLeft < bRight && bLeft < aRight && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Lay out nameplates by priority (selected > flagship > other), stacking overlapped
 * labels downward in whole labelHeight steps. Placement order is priority order;
 * results are returned in the input order.
 */
export function layoutNameplates(
  candidates: readonly NameplateCandidate[],
  _viewport?: NameplateViewport,
  options: NameplateLayoutOptions = {},
): NameplatePlacement[] {
  const rawMaxShift = options.maxShift ?? NAMEPLATE_MAX_SHIFT;
  const maxShift = Math.max(0, Math.floor(finiteOr(rawMaxShift, NAMEPLATE_MAX_SHIFT)));

  const order = candidates.map((candidate, index) => ({ candidate, index }));
  order.sort(
    (a, b) =>
      b.candidate.priority - a.candidate.priority ||
      a.candidate.y - b.candidate.y ||
      a.candidate.x - b.candidate.x ||
      a.index - b.index,
  );

  const placed: NameplateCandidate[] = [];
  const result: NameplatePlacement[] = new Array(candidates.length);

  for (const { candidate, index } of order) {
    const width = Math.max(1, finiteOr(candidate.width, 1));
    const height = Math.max(1, finiteOr(candidate.height, 1));
    const x = finiteOr(candidate.x, 0);
    const y = finiteOr(candidate.y, 0);
    let chosen = y;
    let visible = false;

    for (let shift = 0; shift <= maxShift; shift += 1) {
      const attempt: NameplateCandidate = { ...candidate, x, y: y + shift * height, width, height };
      if (!placed.some((other) => boxesOverlap(attempt, other))) {
        placed.push(attempt);
        chosen = attempt.y;
        visible = true;
        break;
      }
    }

    if (!visible && candidate.alwaysVisible) {
      chosen = y + maxShift * height;
      placed.push({ ...candidate, x, y: chosen, width, height });
      visible = true;
    }

    result[index] = { id: candidate.id, x, y: chosen, visible };
  }

  return result;
}
