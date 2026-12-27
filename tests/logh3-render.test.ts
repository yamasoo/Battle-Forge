import { describe, expect, it, vi } from 'vitest';
import { getFactionPalette } from '../src/render/factionPalette';
import { createLogh3BgmPack } from '../src/logh3/audio/logh3Bgm';
import { createDemoLogh3Battle } from '../src/logh3/tactical/demoBattle';
import { DEFAULT_LOGH3_FORMATIONS } from '../src/logh3/tactical/fleetOrg';
import { Logh3TacticalMap } from '../src/logh3/tactical/map';
import {
  renderLogh3Tactical,
  screenToWorld,
  worldToScreen,
  type Logh3ViewportCamera,
} from '../src/logh3/render/tacticalRenderer';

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
    translate: vi.fn(),
    rotate: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 80 })),
  } as unknown as CanvasRenderingContext2D;
}

describe('BF-reusable faction palettes & LOGH3 Phase 4 tactical renderer', () => {
  it('provides distinct Empire and Alliance UI palettes', () => {
    const emp = getFactionPalette('empire');
    const all = getFactionPalette('alliance');
    expect(emp.surface).not.toBe(all.surface);
    expect(emp.selected).not.toBe(all.selected);
  });

  it('round-trips worldToScreen and screenToWorld coordinates', () => {
    const cam: Logh3ViewportCamera = { centerX: 1024, centerY: 1020, zoom: 0.5 };
    const s = worldToScreen(1500, 800, cam, 1280, 720);
    const w = screenToWorld(s.x, s.y, cam, 1280, 720);
    expect(w.x).toBeCloseTo(1500);
    expect(w.y).toBeCloseTo(800);
  });

  it('renders clean-room demo battle without throwing on mock Canvas 2D', () => {
    const engine = createDemoLogh3Battle();
    expect(engine.fleets).toHaveLength(4);

    const ctx = createMockCtx();
    renderLogh3Tactical(ctx, engine, 1280, 720, {
      viewerFaction: 0,
      palette: getFactionPalette('empire'),
      camera: { centerX: 1024, centerY: 1020, zoom: 0.5 },
      selectedFleetId: 'emp_1',
      revealEnemies: false,
    });

    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.strokeRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled();
  });

  it('decodes RLE tactical map from pack.tacticalMaps via Logh3TacticalMap.fromPack', () => {
    const fakePack = {
      tacticalMaps: {
        blockMask: [0, 0, 0, 0, 0, 0, 0, 0, 15],
        regions: [
          {
            regionId: 8,
            cols: 128,
            rows: 102,
            // 10 open tiles, 4 blocked tiles (id=8), 1 rally tile (id=1), rest open
            rle: [0, 10, 8, 4, 1, 1, 0, 128 * 102 - 15],
            rallyPoints: [[14 * 16, 0]],
          },
        ],
      },
    } as never;

    const map = Logh3TacticalMap.fromPack(fakePack, 8);
    expect(map.isTileBlocked(5, 0)).toBe(false);
    expect(map.isTileBlocked(11, 0)).toBe(true);
    expect(map.tileAt(14, 0)).toBe(1);
    expect(map.rallyPoints).toEqual([{ x: 224, y: 0 }]);
  });

  it('supports fleet rotation, formation change, commander swap, CC0 BGM, and combat VFX rendering', () => {
    const engine = createDemoLogh3Battle();
    const fleet = engine.fleets[0];
    const origHeading = fleet.headingRad;

    // 1. Stationary rotation order
    engine.setFleetOrder(fleet.id, { kind: 'rotate', targetHeadingRad: origHeading + Math.PI / 2 });
    engine.stepTurn();
    expect(fleet.headingRad).toBeGreaterThan(origHeading);
    expect(engine.events.some((e) => e.kind === 'rotated')).toBe(true);

    // 2. Formation change
    const okReform = engine.reformFleet(fleet.id, DEFAULT_LOGH3_FORMATIONS[5]); // Ｔ字
    expect(okReform).toBe(true);
    expect(fleet.formationIndex).toBe(5);
    expect(engine.events.some((e) => e.kind === 'reformed')).toBe(true);

    // 3. Swap commander and adjutant
    const origAdmId = fleet.admiral.id;
    const origAdj = fleet.adjutant!;
    expect(origAdj).not.toBeNull();
    engine.setFleetCommand(fleet.id, origAdj, fleet.admiral);
    expect(fleet.admiral.id).toBe(origAdj.id);
    expect(fleet.adjutant?.id).toBe(origAdmId);

    // 4. LOGH3 BGM pack resolves the bundled symphonic MP3s (shipped with every export)
    const bgmPack = createLogh3BgmPack();
    expect(bgmPack.presentation?.bgm?.battle).toBe('builtin_bgm_symphonic_space_battle');
    expect(bgmPack.assets?.builtin_bgm_symphonic_space_battle?.uri).toBe('./assets/builtin/bgm/symphonic_space_battle.mp3');

    // 5. Render with active beam volley, fortress gun, and defense shield VFX
    fleet.order = { kind: 'defend' };
    const ctx = createMockCtx();
    renderLogh3Tactical(ctx, engine, 1280, 720, {
      viewerFaction: 0,
      palette: getFactionPalette('empire'),
      camera: { centerX: 1024, centerY: 1020, zoom: 0.5 },
      selectedFleetId: fleet.id,
      revealEnemies: true,
      effects: [
        {
          id: 'fx_1',
          kind: 'beam_volley',
          fromX: 420,
          fromY: 820,
          toX: 1120,
          toY: 960,
          attackerName: '帝國本隊司令',
          defenderName: '同盟防禦智將',
          weaponTag: '光線砲齊射',
          damage: 1240,
          defending: true,
          progress: 0.5,
        },
        {
          id: 'fx_2',
          kind: 'fortress_gun',
          fromX: 1120,
          fromY: 960,
          toX: 420,
          toY: 820,
          attackerName: '伊謝爾倫要塞砲',
          defenderName: '帝國本隊司令',
          damage: 1500,
          progress: 0.6,
        },
      ],
    });
    expect(ctx.fillText).toHaveBeenCalled();
  });
});
