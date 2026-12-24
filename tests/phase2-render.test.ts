import { afterEach, describe, expect, it } from 'vitest';
import type { BattleSimulation } from '../src/engine/simulation';
import type { DomainId, FactionId, FormationEntity } from '../src/types';
import { TacticalCamera } from '../src/render/camera';
import { deploymentZoneBounds } from '../src/render/renderer';
import { getDomainPalette, getRenderTheme, setRenderTheme } from '../src/render/theme';

function hexLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function fakeEntity(
  id: string,
  faction: FactionId,
  x: number,
  y: number,
  alive = true,
): FormationEntity {
  return { id, faction, alive, transform: { x, y } } as unknown as FormationEntity;
}

// update() only reads sim.pack.rules while the camera is in its default overview mode.
const idleSim = { pack: { rules: {} } } as unknown as BattleSimulation;

describe('Phase 2 U11: render theme palettes', () => {
  afterEach(() => setRenderTheme('dark'));

  it('makes the paper land palette brighter than the dark one', () => {
    const dark = getDomainPalette('land', 'dark');
    const paper = getDomainPalette('land', 'paper');
    expect(paper.backgroundTop).not.toBe(dark.backgroundTop);
    expect(paper.backgroundBottom).not.toBe(dark.backgroundBottom);
    expect(hexLuminance(paper.backgroundTop)).toBeGreaterThan(hexLuminance(dark.backgroundTop));
    expect(hexLuminance(paper.backgroundBottom)).toBeGreaterThan(hexLuminance(dark.backgroundBottom));
  });

  it('keeps every domain light in paper mode and dark in dark mode', () => {
    for (const domain of ['naval', 'land', 'space'] as DomainId[]) {
      const dark = getDomainPalette(domain, 'dark');
      const paper = getDomainPalette(domain, 'paper');
      expect(hexLuminance(paper.backgroundTop)).toBeGreaterThan(hexLuminance(dark.backgroundTop));
      expect(hexLuminance(paper.backgroundBottom)).toBeGreaterThan(hexLuminance(dark.backgroundBottom));
      expect(paper.minimapBackground).not.toBe(dark.minimapBackground);
      expect(paper.worldBoundary).not.toBe(dark.worldBoundary);
      expect(paper.deploymentBlueFill).not.toBe(dark.deploymentBlueFill);
    }
  });

  it('uses dark nameplate text with a distinct stroke in paper mode', () => {
    const dark = getDomainPalette('land', 'dark');
    const paper = getDomainPalette('land', 'paper');
    expect(paper.nameplateStroke).not.toBe(dark.nameplateStroke);
    expect(hexLuminance(paper.nameplateBlue)).toBeLessThan(hexLuminance(dark.nameplateBlue));
    expect(hexLuminance(paper.nameplateRed)).toBeLessThan(hexLuminance(dark.nameplateRed));
    expect(hexLuminance(paper.nameplateBlue)).toBeLessThan(128);
  });

  it('switches the active theme and defaults getDomainPalette to it', () => {
    expect(getRenderTheme()).toBe('dark');
    setRenderTheme('paper');
    expect(getRenderTheme()).toBe('paper');
    expect(getDomainPalette('land')).toEqual(getDomainPalette('land', 'paper'));
    setRenderTheme('dark');
    expect(getRenderTheme()).toBe('dark');
    expect(getDomainPalette('land')).toEqual(getDomainPalette('land', 'dark'));
  });
});

describe('Phase 2 P4: deterministic camera shake', () => {
  it('produces the same offset for the same input and stays within bounds', () => {
    const a = new TacticalCamera();
    const b = new TacticalCamera();
    a.addShake(6, 0.35);
    b.addShake(6, 0.35);
    const first = a.getShakeOffset();
    expect(first).toEqual(b.getShakeOffset());
    expect(Math.hypot(first.x, first.y)).toBeGreaterThan(0);
    expect(Math.hypot(first.x, first.y)).toBeLessThanOrEqual(6);
    expect(a.getShakeOffset()).toEqual(first);

    a.update(idleSim, null, 0.1);
    b.update(idleSim, null, 0.1);
    expect(a.getShakeOffset()).toEqual(b.getShakeOffset());
  });

  it('decays linearly and returns to zero after the duration', () => {
    const cam = new TacticalCamera();
    cam.addShake(8, 0.4);
    cam.update(idleSim, null, 0.2);
    const mid = cam.getShakeOffset();
    expect(Math.hypot(mid.x, mid.y)).toBeGreaterThan(0);
    // Half of the remaining time -> half strength (8 * 0.2 / 0.4 = 4).
    expect(Math.hypot(mid.x, mid.y)).toBeLessThanOrEqual(4 + 1e-9);

    cam.update(idleSim, null, 0.2);
    expect(cam.getShakeOffset()).toEqual({ x: 0, y: 0 });
    cam.update(idleSim, null, 1);
    expect(cam.getShakeOffset()).toEqual({ x: 0, y: 0 });
  });

  it('uses default strength/duration and clears after 0.35s', () => {
    const cam = new TacticalCamera();
    cam.addShake();
    expect(Math.hypot(cam.getShakeOffset().x, cam.getShakeOffset().y)).toBeGreaterThan(0);
    cam.update(idleSim, null, 0.35);
    expect(cam.getShakeOffset()).toEqual({ x: 0, y: 0 });
  });
});

describe('Phase 2 S4: deploymentZoneBounds', () => {
  it('expands the bounding box of a faction\'s alive units by expand', () => {
    const entities = [fakeEntity('b1', 'blue', 1000, 2000), fakeEntity('b2', 'blue', 3000, 2500)];
    expect(deploymentZoneBounds(entities, 'blue', 10000, 8000, 240)).toEqual({
      x: 760,
      y: 1760,
      width: 2480,
      height: 980,
    });
  });

  it('clamps the expanded box to the world bounds', () => {
    const entities = [fakeEntity('b1', 'blue', 50, 7900), fakeEntity('b2', 'blue', 200, 7600)];
    expect(deploymentZoneBounds(entities, 'blue', 10000, 8000, 240)).toEqual({
      x: 0,
      y: 7360,
      width: 440,
      height: 640,
    });
  });

  it('returns null when a faction has no alive units', () => {
    expect(deploymentZoneBounds([], 'blue', 10000, 8000, 240)).toBeNull();
    const entities = [fakeEntity('b1', 'blue', 1000, 1000, false), fakeEntity('r1', 'red', 2000, 2000)];
    expect(deploymentZoneBounds(entities, 'blue', 10000, 8000, 240)).toBeNull();
    expect(deploymentZoneBounds(entities, 'red', 10000, 8000, 240)).toEqual({
      x: 1760,
      y: 1760,
      width: 480,
      height: 480,
    });
  });
});
