import type { DivisionFormationId, FormationEntity, Vec2 } from '../types';

export const DIVISION_FORMATIONS: Array<{ id: DivisionFormationId; label: string }> = [
  { id: 'line_ahead', label: '單縱陣' },
  { id: 'line_abreast', label: '單橫陣' },
  { id: 'echelon', label: '梯陣' },
  { id: 'wedge', label: '楔形陣' },
];

export function getDivisionFormationLabel(id: DivisionFormationId | undefined): string {
  return DIVISION_FORMATIONS.find((f) => f.id === id)?.label ?? '單縱陣';
}

/**
 * Offset of a formation slot from the flagship, in its local frame.
 * Slot 0 is the flagship itself.
 */
export function divisionSlotOffset(
  slotIndex: number,
  formation: DivisionFormationId,
  spacing: number,
): { forward: number; right: number } {
  if (slotIndex <= 0) return { forward: 0, right: 0 };
  if (formation === 'line_ahead') return { forward: -slotIndex * spacing, right: 0 };
  if (formation === 'echelon') {
    return { forward: -slotIndex * spacing * 0.72, right: slotIndex * spacing * 0.72 };
  }
  const side = slotIndex % 2 === 1 ? 1 : -1;
  const rank = Math.ceil(slotIndex / 2);
  if (formation === 'line_abreast') return { forward: 0, right: side * rank * spacing };
  // wedge (V-formation)
  return { forward: -rank * spacing * 0.78, right: side * rank * spacing * 0.78 };
}

/**
 * Compute the world-space formation slot for a subordinate unit (slotIndex >= 1)
 * relative to its division flagship's position and heading.
 */
export function computeDivisionSlot(
  flagship: FormationEntity,
  slotIndex: number,
  formation: DivisionFormationId,
  spacing: number,
  handedness: 1 | -1 = flagship.divisionHandedness ?? 1,
): Vec2 {
  const cos = Math.cos(flagship.transform.angle);
  const sin = Math.sin(flagship.transform.angle);
  // Forward unit vector: (cos, sin), Right unit vector: (-sin, cos)
  const offset = divisionSlotOffset(slotIndex, formation, spacing);
  const forward = offset.forward;
  const right = offset.right * handedness;
  return {
    x: flagship.transform.x + cos * forward - sin * right,
    y: flagship.transform.y + sin * forward + cos * right,
  };
}

export function getDivisionFlagship(
  divisionId: string,
  allEntities: FormationEntity[],
): FormationEntity | null {
  let lead: FormationEntity | null = null;
  for (const e of allEntities) {
    if (!e.alive || e.divisionId !== divisionId) continue;
    if (!lead || e.divisionRoleIndex < lead.divisionRoleIndex) {
      lead = e;
    }
  }
  return lead;
}

/**
 * Matches a division's deployment to its formation slots.
 *
 * Slots are defined relative to the flagship's right-hand side, so two armies deployed as
 * mirror images (the usual way scenarios are authored) used to get opposite assignments: one
 * side started in formation while the other spent the opening minutes swapping units across
 * its own line. That made mirrored battles lopsided (the Waterloo reference was won ~80% of
 * the time by whichever army stood in the north).
 *
 * For each division this tries both handedness (+1 right / -1 mirrored left), assigns every
 * subordinate the nearest free slot, and keeps whichever fits the deployment better. It is
 * purely geometric, so it never depends on faction labels or list order. The flagship keeps
 * slot 0; on a tie the default (+1) and the authored order win, so existing layouts that
 * already fit are unchanged.
 */
export function assignDivisionSlotsByLayout(entities: FormationEntity[], spacing: number): void {
  const byDivision = new Map<string, FormationEntity[]>();
  for (const e of entities) {
    if (!e.alive) continue;
    const list = byDivision.get(e.divisionId) ?? [];
    list.push(e);
    byDivision.set(e.divisionId, list);
  }
  for (const members of byDivision.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.divisionRoleIndex - b.divisionRoleIndex);
    const [flagship, ...rest] = members;
    const formation = flagship.orders.divisionFormation ?? rest[0].orders.divisionFormation ?? 'line_ahead';
    const originalIndices = rest.map((m) => m.divisionRoleIndex).sort((a, b) => a - b);

    const plan = (hand: 1 | -1): { cost: number; order: FormationEntity[] } => {
      const pool = [...rest];
      const order: FormationEntity[] = [];
      let cost = 0;
      for (let slot = 1; slot <= rest.length; slot++) {
        const pos = computeDivisionSlot(flagship, slot, formation, spacing, hand);
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < pool.length; i++) {
          const dx = pool[i].transform.x - pos.x;
          const dy = pool[i].transform.y - pos.y;
          const d = dx * dx + dy * dy;
          if (d < bestD - 1e-6) {
            bestD = d;
            best = i;
          }
        }
        cost += bestD;
        order.push(pool.splice(best, 1)[0]);
      }
      return { cost, order };
    };

    const right = plan(1);
    const left = plan(-1);
    const useLeft = left.cost < right.cost * 0.98; // clear win only, so near-symmetric cases keep +1
    const chosen = useLeft ? left : right;
    const hand: 1 | -1 = useLeft ? -1 : 1;
    chosen.order.forEach((m, i) => {
      m.divisionRoleIndex = originalIndices[i];
    });
    for (const m of members) m.divisionHandedness = hand;
  }
}
