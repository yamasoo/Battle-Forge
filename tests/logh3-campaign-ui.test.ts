import { describe, expect, it, vi } from 'vitest';
import { getFactionPalette } from '../src/render/factionPalette';
import {
  pickStrategicNodeAt,
  renderStrategicMap,
  resolveNodeScreenPos,
} from '../src/render/strategicMapRenderer';
import { LOGH3_REGION_COORDS, LOGH3_SPECIAL_REGIONS } from '../src/logh3/campaign/layout';
import { createInitialLogh3Campaign } from '../src/logh3/campaign/state';

function createMockCtx(): CanvasRenderingContext2D {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe('BF-reusable strategic map renderer & LOGH3 Phase 6 layout', () => {
  it('defines normalized coordinates for all 32 star regions', () => {
    for (let i = 0; i < 32; i += 1) {
      const c = LOGH3_REGION_COORDS[i];
      expect(c).toBeDefined();
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(1);
    }
  });

  it('picks strategic nodes accurately by screen coordinates and renders cleanly', () => {
    const state = createInitialLogh3Campaign();
    const viewW = 1280;
    const viewH = 720;
    const iserlohnPos = resolveNodeScreenPos(13, 32, viewW, viewH, LOGH3_REGION_COORDS);
    const hit = pickStrategicNodeAt(
      state.graph,
      iserlohnPos.x + 2,
      iserlohnPos.y - 2,
      viewW,
      viewH,
      LOGH3_REGION_COORDS,
    );
    expect(hit).toBe(13);

    const ctx = createMockCtx();
    renderStrategicMap(ctx, state.graph, viewW, viewH, {
      palette: getFactionPalette('empire'),
      viewerFaction: 0,
      selectedRegionId: 13,
      selectedFleetId: state.fleets[0].id,
      nodeCoords: LOGH3_REGION_COORDS,
      specialNodes: LOGH3_SPECIAL_REGIONS,
      fleets: state.fleets,
    });

    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled();
  });
});
