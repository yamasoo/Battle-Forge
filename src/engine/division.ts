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
): Vec2 {
  const cos = Math.cos(flagship.transform.angle);
  const sin = Math.sin(flagship.transform.angle);
  // Forward unit vector: (cos, sin), Right unit vector: (-sin, cos)
  const { forward, right } = divisionSlotOffset(slotIndex, formation, spacing);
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
