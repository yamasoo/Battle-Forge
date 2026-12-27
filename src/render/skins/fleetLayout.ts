/** One ship slot in unit-local space: +X is forward, both axes span -0.5..0.5 of the unit footprint. */
export interface FleetSlot {
  x: number;
  y: number;
}

/**
 * Ship slots for a massed-fleet unit, ordered from the core outwards.
 * Slot 0 is the flagship; losses are shown by dropping slots from the end.
 */
export function fleetSlots(stanceId: string): readonly FleetSlot[] {
  let slots = cache.get(stanceId);
  if (!slots) {
    slots = buildSlots(stanceId);
    cache.set(stanceId, slots);
  }
  return slots;
}

/** How many ships to draw for the remaining strength (never zero while the unit is on the map). */
export function visibleShipCount(total: number, integrity: number, maxIntegrity: number): number {
  const ratio = Math.min(1, Math.max(0, integrity / Math.max(1, maxIntegrity)));
  return Math.max(1, Math.round(total * ratio));
}

const cache = new Map<string, readonly FleetSlot[]>();

/** Evenly spaced offsets centred on zero, `span` wide in total. */
function spread(count: number, span: number): number[] {
  if (count <= 1) return [0];
  return Array.from({ length: count }, (_, i) => (i / (count - 1) - 0.5) * span);
}

/** Rows listed front to back, each with its own ship count and width. */
function rows(counts: readonly number[], width: (row: number) => number): FleetSlot[] {
  const xs = spread(counts.length, 0.88).reverse();
  return counts.flatMap((count, r) => spread(count, width(r)).map((y) => ({ x: xs[r], y })));
}

function buildSlots(stanceId: string): FleetSlot[] {
  let slots: FleetSlot[];
  switch (stanceId) {
    case 'spindle': {
      const counts = [1, 2, 3, 4, 5, 5, 5, 5, 4, 3, 2, 1];
      slots = rows(counts, (r) => (counts[r] - 1) * 0.215);
      break;
    }
    case 'crane_wing':
      // Wings swept forward around a held-back centre.
      slots = [0, 1, 2].flatMap((rank) =>
        spread(15, 0.92).map((y) => ({ x: -0.42 + rank * 0.2 + Math.abs(y) * 0.92, y })),
      );
      break;
    case 'circular':
      slots = [
        { x: 0, y: 0 },
        ...[6, 13, 20].flatMap((count, ring) =>
          Array.from({ length: count }, (_, i) => {
            const angle = (i / count) * Math.PI * 2;
            const radius = 0.15 * (ring + 1);
            return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
          }),
        ),
      ];
      break;
    case 'column':
      slots = rows(Array.from({ length: 13 }, () => 3), () => 0.6);
      break;
    case 'echelon':
      slots = [0, 1, 2, 3].flatMap((rank) =>
        spread(10, 0.9).map((y) => ({ x: 0.2 - rank * 0.15 + y * 0.52, y })),
      );
      break;
    default:
      slots = rows(Array.from({ length: 6 }, () => 7), () => 0.86);
  }
  return slots.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
}
