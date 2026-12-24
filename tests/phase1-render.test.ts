import { describe, expect, it } from 'vitest';
import {
  layoutNameplates,
  NAMEPLATE_PRIORITY,
  type NameplateCandidate,
  type NameplatePlacement,
} from '../src/render/nameplateLayout';
import {
  MINIMAP_MARGIN,
  MINIMAP_SIZE,
  minimapRect,
  minimapToWorld,
  worldToMinimap,
  type MinimapRect,
} from '../src/render/minimap';

const viewport = { width: 1280, height: 800, insetTop: 52, insetBottom: 160 };

function overlaps(a: NameplatePlacement, b: NameplatePlacement, width: number, height: number): boolean {
  return (
    a.x - width / 2 < b.x + width / 2 &&
    b.x - width / 2 < a.x + width / 2 &&
    a.y < b.y + height &&
    b.y < a.y + height
  );
}

function plate(
  id: string,
  y: number,
  priority: number,
  extra: Partial<NameplateCandidate> = {},
): NameplateCandidate {
  return { id, x: 100, y, width: 80, height: 18, priority, ...extra };
}

describe('Phase 1 U1: nameplate de-overlap layout', () => {
  it('leaves separated nameplates at their original coordinates', () => {
    const input = [
      plate('a', 50, NAMEPLATE_PRIORITY.other),
      plate('b', 90, NAMEPLATE_PRIORITY.flagship),
      plate('c', 50, NAMEPLATE_PRIORITY.other, { x: 300 }),
    ];
    const result = layoutNameplates(input, viewport);
    expect(result).toEqual([
      { id: 'a', x: 100, y: 50, visible: true },
      { id: 'b', x: 100, y: 90, visible: true },
      { id: 'c', x: 300, y: 50, visible: true },
    ]);
  });

  it('stacks overlapping plates downward by labelHeight without overlap', () => {
    const input = [
      plate('low', 50, NAMEPLATE_PRIORITY.other),
      plate('flag', 50, NAMEPLATE_PRIORITY.flagship),
      plate('selected', 50, NAMEPLATE_PRIORITY.selected, { alwaysVisible: true }),
    ];
    const result = layoutNameplates(input, viewport);
    expect(result).toEqual([
      { id: 'low', x: 100, y: 86, visible: true },
      { id: 'flag', x: 100, y: 68, visible: true },
      { id: 'selected', x: 100, y: 50, visible: true },
    ]);
    const boxes = result.map((p) => ({ ...p, x: p.x }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(overlaps(boxes[i], boxes[j], 80, 18)).toBe(false);
      }
    }
  });

  it('places the selected plate first and keeps it visible', () => {
    const input = [
      plate('other-1', 50, NAMEPLATE_PRIORITY.other),
      plate('selected', 50, NAMEPLATE_PRIORITY.selected, { alwaysVisible: true }),
      plate('flagship', 50, NAMEPLATE_PRIORITY.flagship),
      plate('other-2', 50, NAMEPLATE_PRIORITY.other),
    ];
    const result = layoutNameplates(input, viewport);
    const byId = new Map(result.map((p) => [p.id, p]));
    expect(byId.get('selected')).toEqual({ id: 'selected', x: 100, y: 50, visible: true });
    expect(byId.get('flagship')?.y).toBe(68);
    expect(byId.get('other-1')?.y).toBe(86);
    expect(byId.get('other-2')?.y).toBe(104);
    for (const placement of result) expect(placement.visible).toBe(true);
  });

  it('hides the lowest-priority plate once the maximum shift is exhausted', () => {
    const input = Array.from({ length: 5 }, (_, i) => plate(`p${i}`, 50, 0));
    const result = layoutNameplates(input, viewport);
    expect(result.map((p) => p.y)).toEqual([50, 68, 86, 104, 50]);
    expect(result.map((p) => p.visible)).toEqual([true, true, true, true, false]);
  });

  it('keeps an alwaysVisible plate visible even when every shifted slot is taken', () => {
    const input = [
      plate('selected', 50, 0, { alwaysVisible: true }),
      plate('a', 50, 1),
      plate('b', 50, 1),
      plate('c', 50, 1),
      plate('d', 50, 1),
    ];
    const result = layoutNameplates(input, viewport);
    const byId = new Map(result.map((p) => [p.id, p]));
    expect(byId.get('a')?.y).toBe(50);
    expect(byId.get('d')?.y).toBe(104);
    expect(byId.get('selected')?.visible).toBe(true);
    expect(byId.get('selected')?.y).toBe(104);
  });
});

describe('Phase 1 U3: minimap geometry', () => {
  it('anchors the minimap above the dock in the bottom-right corner', () => {
    expect(MINIMAP_SIZE).toBe(160);
    expect(MINIMAP_MARGIN).toBe(12);
    expect(minimapRect(viewport)).toEqual({ x: 1108, y: 468, width: 160, height: 160 });
  });

  it('keeps the minimap inside the clear area and respects the top inset', () => {
    const rect = minimapRect(viewport);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(viewport.insetTop + 8);
    expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height - viewport.insetBottom);

    const shortViewport = { width: 1280, height: 400, insetTop: 52, insetBottom: 300 };
    const shortRect = minimapRect(shortViewport);
    expect(shortRect.y).toBe(shortViewport.insetTop + 8);
  });

  it('never produces infinite coordinates for degenerate viewports', () => {
    for (const vp of [
      { width: 0, height: 0, insetTop: 0, insetBottom: 0 },
      { width: -1280, height: -800, insetTop: -10, insetBottom: -20 },
    ]) {
      const rect = minimapRect(vp);
      expect(Number.isFinite(rect.x)).toBe(true);
      expect(Number.isFinite(rect.y)).toBe(true);
      expect(rect.width).toBe(160);
      expect(rect.height).toBe(160);
    }
  });

  it('maps world corners and centre linearly onto the minimap rect', () => {
    const rect = minimapRect(viewport);
    expect(worldToMinimap(0, 0, rect, 40000, 30000)).toEqual({ x: 1108, y: 468 });
    expect(worldToMinimap(40000, 30000, rect, 40000, 30000)).toEqual({ x: 1268, y: 628 });
    expect(worldToMinimap(20000, 15000, rect, 40000, 30000)).toEqual({ x: 1188, y: 548 });
  });

  it('round-trips four corners and the midpoint between world and minimap', () => {
    const rect = minimapRect(viewport);
    const worldWidth = 48000;
    const worldHeight = 32000;
    const points = [
      { x: 0, y: 0 },
      { x: worldWidth, y: 0 },
      { x: 0, y: worldHeight },
      { x: worldWidth, y: worldHeight },
      { x: worldWidth / 2, y: worldHeight / 2 },
    ];
    for (const point of points) {
      const mini = worldToMinimap(point.x, point.y, rect, worldWidth, worldHeight);
      const back = minimapToWorld(mini.x, mini.y, rect, worldWidth, worldHeight);
      expect(back.x).toBeCloseTo(point.x, 8);
      expect(back.y).toBeCloseTo(point.y, 8);
    }
  });

  it('maps minimap corners back to world corners', () => {
    const rect: MinimapRect = minimapRect(viewport);
    expect(minimapToWorld(rect.x, rect.y, rect, 10000, 20000)).toEqual({ x: 0, y: 0 });
    expect(minimapToWorld(rect.x + rect.width, rect.y + rect.height, rect, 10000, 20000)).toEqual({
      x: 10000,
      y: 20000,
    });
    expect(minimapToWorld(rect.x + rect.width / 2, rect.y + rect.height / 2, rect, 10000, 20000)).toEqual({
      x: 5000,
      y: 10000,
    });
  });
});
