import type { FactionId } from '../types';

export interface MapClickInput {
  clicked: { id: string; faction: FactionId } | null;
  selectedId: string | null;
  appendMode: boolean;
  shiftKey: boolean;
}

export type MapClickAction =
  | { type: 'select'; entityId: string }
  | { type: 'target'; entityId: string }
  | { type: 'waypoint'; append: boolean }
  | { type: 'none' };

/**
 * Decide what a map click means. Clicking a unit always wins over waypoint mode, so
 * the append-waypoint toggle can never block selecting or targeting a unit.
 */
export function resolveMapClick(input: MapClickInput): MapClickAction {
  const { clicked, selectedId, appendMode, shiftKey } = input;
  if (clicked) {
    if (clicked.faction === 'blue') return { type: 'select', entityId: clicked.id };
    return selectedId ? { type: 'target', entityId: clicked.id } : { type: 'none' };
  }
  if (!selectedId) return { type: 'none' };
  return { type: 'waypoint', append: appendMode || shiftKey };
}