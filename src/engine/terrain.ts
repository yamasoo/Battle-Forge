import type { DomainRules, TerrainKind, TerrainModifiers, TerrainPatch } from '../types';

export function sampleTerrainKind(patches: TerrainPatch[], x: number, y: number): TerrainKind {
  // Later patches in the array take precedence (e.g. reef inside shoal, hill peak)
  for (let i = patches.length - 1; i >= 0; i--) {
    const p = patches[i];
    const dx = x - p.x;
    const dy = y - p.y;
    const angle = -(p.angle ?? 0);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const nx = lx / Math.max(1, p.rx);
    const ny = ly / Math.max(1, p.ry);
    if (nx * nx + ny * ny <= 1) {
      return p.kind;
    }
  }
  return 'open';
}

export function getTerrainModifiersAt(
  rules: DomainRules,
  patches: TerrainPatch[],
  x: number,
  y: number,
): { kind: TerrainKind; modifiers: TerrainModifiers } {
  const kind = sampleTerrainKind(patches, x, y);
  return {
    kind,
    modifiers: rules.terrainRules[kind] ?? rules.terrainRules.open,
  };
}
