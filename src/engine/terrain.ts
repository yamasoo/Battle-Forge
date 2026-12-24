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

function signed(value: number, digits = 0): string {
  const rounded = digits === 0 ? Math.round(value) : Number(value.toFixed(digits));
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

/** Human-readable list of a terrain's modifiers, e.g. 「射程 +18%・防禦 +14・速度 -18%」. */
export function describeTerrainModifiers(modifiers: TerrainModifiers): string {
  const parts: string[] = [];
  const speedPct = (modifiers.speedMult - 1) * 100;
  if (Math.abs(speedPct) > 0.5) parts.push(`速度 ${signed(speedPct)}%`);
  if (Math.abs(modifiers.defenseBonus) > 1e-6) parts.push(`防禦 ${signed(modifiers.defenseBonus)}`);
  const rangePct = modifiers.rangeBonus * 100;
  if (Math.abs(rangePct) > 0.5) parts.push(`射程 ${signed(rangePct)}%`);
  if (modifiers.cavalryPenalty > 0) parts.push(`騎兵 ${signed(-modifiers.cavalryPenalty)}`);
  if (modifiers.cohesionDrain > 0) parts.push(`士氣 -${modifiers.cohesionDrain.toFixed(1)}／秒`);
  return parts.length > 0 ? parts.join('・') : '無修正';
}

export function terrainSummary(
  rules: DomainRules,
  patches: TerrainPatch[],
  x: number,
  y: number,
): { kind: TerrainKind; label: string; detail: string } {
  const { kind, modifiers } = getTerrainModifiersAt(rules, patches, x, y);
  return { kind, label: modifiers.label, detail: describeTerrainModifiers(modifiers) };
}
