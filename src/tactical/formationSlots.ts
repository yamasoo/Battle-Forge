/**
 * Generic center-relative formation slot projection primitives.
 *
 * Designed so LOGH3's 41-slot / 8-formation system and Battle-Forge's
 * realtime fleet/division layouts (`fleetLayout.ts`) can share one pure
 * data-driven geometry model.
 */

export interface FormationSlotOffset {
  index: number;
  /** Forward axis offset in local formation space (positive = ahead of flagship). */
  x: number;
  /** Lateral axis offset in local formation space (positive = starboard/right). */
  y: number;
}

export interface FormationSlotTable {
  centreIndex: number;
  slots: FormationSlotOffset[];
}

export interface FormationUnitAssignment {
  unitId: string;
  slotIndex: number;
}

export interface ProjectedSlotPosition {
  unitId: string;
  slotIndex: number;
  x: number;
  y: number;
}

/**
 * Rotate a local formation offset `(slot.x, slot.y)` by `headingRad`
 * (0 = east, matching Battle-Forge's Transform2D convention) and translate
 * by the anchor `(originX, originY)`.
 */
export function projectSlotOffset(
  originX: number,
  originY: number,
  headingRad: number,
  slot: Pick<FormationSlotOffset, 'x' | 'y'>,
  scale = 1,
): { x: number; y: number } {
  const cos = Math.cos(headingRad);
  const sin = Math.sin(headingRad);
  const lx = slot.x * scale;
  const ly = slot.y * scale;
  return {
    x: originX + lx * cos - ly * sin,
    y: originY + lx * sin + ly * cos,
  };
}

/** Look up a slot by its index in a slot table. */
export function findFormationSlot(
  table: FormationSlotTable,
  slotIndex: number,
): FormationSlotOffset | undefined {
  const direct = table.slots[slotIndex];
  if (direct && direct.index === slotIndex) return direct;
  return table.slots.find((s) => s.index === slotIndex);
}

/** Project all assigned units in a formation to world coordinates. */
export function projectFormationPositions(
  originX: number,
  originY: number,
  headingRad: number,
  table: FormationSlotTable,
  assignments: readonly FormationUnitAssignment[],
  scale = 1,
): ProjectedSlotPosition[] {
  const out: ProjectedSlotPosition[] = [];
  for (const a of assignments) {
    const slot = findFormationSlot(table, a.slotIndex);
    if (!slot) continue;
    const pos = projectSlotOffset(originX, originY, headingRad, slot, scale);
    out.push({ unitId: a.unitId, slotIndex: a.slotIndex, x: pos.x, y: pos.y });
  }
  return out;
}
