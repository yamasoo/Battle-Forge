import { describe, expect, it } from 'vitest';
import { TacticalCamera } from '../src/render/camera';
import {
  indicatorSafeArea,
  isInsideClearViewport,
  layoutIndicator,
  type IndicatorLayout,
  type IndicatorPoint,
  type IndicatorViewport,
} from '../src/render/indicatorLayout';

const viewport: IndicatorViewport = { width: 1280, height: 800, insetTop: 52, insetBottom: 160 };

function mustLayout(point: IndicatorPoint, vp: IndicatorViewport = viewport): IndicatorLayout {
  const layout = layoutIndicator(point, vp);
  if (!layout) throw new Error(`expected an indicator for (${point.x}, ${point.y})`);
  return layout;
}

describe('Phase 0 U2: offscreen indicator layout', () => {
  it('derives the safe area from viewport insets and camera column reserve', () => {
    expect(indicatorSafeArea(viewport)).toEqual({ left: 56, right: 1096, top: 72, bottom: 616 });
    expect(indicatorSafeArea({ width: 1280, height: 800, insetTop: 100, insetBottom: 40 })).toEqual({
      left: 56,
      right: 1096,
      top: 116,
      bottom: 680,
    });
  });

  it('clamps all four edge inputs into the safe area', () => {
    const edgeCases: Array<{ input: IndicatorPoint; align: IndicatorLayout['align'] }> = [
      { input: { x: -500, y: 400 }, align: 'left' },
      { input: { x: 2000, y: 400 }, align: 'right' },
      { input: { x: 600, y: -300 }, align: 'center' },
      { input: { x: 600, y: 1200 }, align: 'center' },
    ];
    for (const { input, align } of edgeCases) {
      const layout = mustLayout(input);
      expect(layout.ex).toBeLessThanOrEqual(1280 - 184);
      expect(layout.ey).toBeGreaterThanOrEqual(72);
      expect(layout.ey).toBeLessThanOrEqual(800 - 120);
      expect(layout.ey).toBeGreaterThanOrEqual(72);
      expect(layout.ey).toBeLessThanOrEqual(616);
      expect(layout.align).toBe(align);
      expect(layout.labelY).toBeLessThanOrEqual(616);
    }
  });

  it('keeps the right-edge label out of the camera button column', () => {
    const layout = mustLayout({ x: 2000, y: 400 });
    expect(layout.ex).toBe(1096);
    expect(layout.align).toBe('right');
    // The minimap starts at w-172; right-aligned text grows leftward from labelX.
    expect(layout.labelX).toBeLessThanOrEqual(1280 - 184);
  });

  it('keeps the bottom-edge label above the safe bottom', () => {
    const layout = mustLayout({ x: 600, y: 1200 });
    expect(layout.ey).toBe(616);
    expect(layout.labelY).toBe(616);
  });

  it('does not draw indicators for points inside the clear viewport', () => {
    expect(layoutIndicator({ x: 640, y: 400 }, viewport)).toBeNull();
    expect(layoutIndicator({ x: 24, y: 76 }, viewport)).toBeNull();
    expect(layoutIndicator({ x: 1256, y: 616 }, viewport)).toBeNull();
    expect(isInsideClearViewport({ x: 640, y: 400 }, viewport)).toBe(true);
    expect(isInsideClearViewport({ x: 640, y: 60 }, viewport)).toBe(false);
    expect(isInsideClearViewport({ x: 640, y: 700 }, viewport)).toBe(false);
  });

  it('clamps indicators hidden behind the top bar and the command dock', () => {
    const underTopBar = mustLayout({ x: 640, y: 60 });
    expect(underTopBar.ey).toBe(72);
    expect(underTopBar.labelY).toBe(88);
    const behindDock = mustLayout({ x: 640, y: 700 });
    expect(behindDock.ey).toBe(616);
    expect(behindDock.labelY).toBe(616);
  });

  it('returns a copy of the camera viewport', () => {
    const camera = new TacticalCamera();
    camera.setViewport(1280, 800, 52, 160);
    const first = camera.getViewport();
    expect(first).toEqual(viewport);
    first.width = 999;
    first.insetBottom = 0;
    expect(camera.getViewport()).toEqual(viewport);
  });
});
