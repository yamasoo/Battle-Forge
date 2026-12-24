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
  let localForward = 0;
  let localRight = 0;

  if (formation === 'line_ahead') {
    localForward = -slotIndex * spacing;
    localRight = 0;
  } else if (formation === 'line_abreast') {
    const side = slotIndex % 2 === 1 ? 1 : -1;
    const rank = Math.ceil(slotIndex / 2);
    localForward = 0;
    localRight = side * rank * spacing;
  } else if (formation === 'echelon') {
    localForward = -slotIndex * spacing * 0.72;
    localRight = slotIndex * spacing * 0.72;
  } else {
    // wedge (V-formation)
    const side = slotIndex % 2 === 1 ? 1 : -1;
    const rank = Math.ceil(slotIndex / 2);
    localForward = -rank * spacing * 0.78;
    localRight = side * rank * spacing * 0.78;
  }

  return {
    x: flagship.transform.x + cos * localForward - sin * localRight,
    y: flagship.transform.y + sin * localForward + cos * localRight,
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
