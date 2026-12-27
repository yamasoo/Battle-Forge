import type { DomainId, TerrainKind } from '../types';
import { getFactionPalette, type FactionPaletteId } from './factionPalette';

export type RenderTheme = 'dark' | 'paper';

export interface TerrainStyle {
  fill: string;
  stroke: string;
  detail?: string;
}

export interface DomainPalette {
  domain: DomainId;
  theme: RenderTheme;

  // Background & grid
  backgroundTop: string;
  backgroundMid: string;
  backgroundBottom: string;
  gridLine: string;
  waveGlint: string;
  starfield: string;

  // Terrain
  terrain: Record<TerrainKind, TerrainStyle>;
  terrainLabel: string;

  // Text, nameplates & floating combat text
  textStroke: string;
  nameplateStroke: string;
  nameplateBlue: string;
  nameplateBlueSelected: string;
  nameplateRed: string;
  nameplateDead: string;
  nameplateBarBg: string;
  floatingTextStroke: string;

  // Offscreen enemy indicators
  offscreenArrow: string;
  offscreenText: string;
  offscreenStroke: string;

  // World boundary & deployment zones
  worldBoundary: string;
  safeMargin: string;
  deploymentBlueFill: string;
  deploymentBlueStroke: string;
  deploymentBlueLabel: string;
  deploymentRedFill: string;
  deploymentRedStroke: string;
  deploymentRedLabel: string;

  // Wavering warning
  wavering: string;

  // Minimap
  minimapBackground: string;
  minimapBorder: string;
  minimapTerrain: Record<TerrainKind, string>;
  minimapViewportFill: string;
  minimapViewportStroke: string;
  minimapObjectiveFill: string;
  minimapObjectiveStroke: string;
  minimapSelected: string;

  // Units, trails & selection overlays
  unitOutline: string;
  unitOutlineSelected: string;
  unitOutlineWarn: string;
  unitDetail: string;
  trailRgb: string;
  rangeRing: string;
  waypoint: string;
  waypointDivision: string;
  waypointNumber: string;
  targetLine: string;
  targetBracket: string;
}

let currentTheme: RenderTheme = 'dark';
let currentFactionPalette: FactionPaletteId | null = null;

export function setRenderTheme(theme: RenderTheme): void {
  currentTheme = theme;
}

export function getRenderTheme(): RenderTheme {
  return currentTheme;
}

export function setFactionRenderPalette(paletteId: FactionPaletteId | null): void {
  currentFactionPalette = paletteId;
}

export function getFactionRenderPalette(): FactionPaletteId | null {
  return currentFactionPalette;
}

/**
 * Overlay a LOGH-inspired faction bridge palette (`empire` blue-gold or
 * `alliance` crimson-bronze) onto a Battle-Forge `DomainPalette`.
 */
export function applyFactionPaletteToDomain(
  base: DomainPalette,
  paletteId: FactionPaletteId,
): DomainPalette {
  const fp = getFactionPalette(paletteId);
  return {
    ...base,
    backgroundTop: fp.mapVoid,
    backgroundMid: fp.surfaceDark,
    backgroundBottom: fp.mapVoid,
    gridLine: fp.mapGrid,
    nameplateBlue: fp.friendlyColor,
    nameplateBlueSelected: fp.selected,
    nameplateRed: fp.enemyColor,
    worldBoundary: fp.mapBorder,
    minimapBackground: fp.surfaceDark,
    minimapBorder: fp.mapBorder,
    minimapSelected: fp.selected,
    targetBracket: fp.radarBlip,
  };
}

const TERRAIN_KINDS: readonly TerrainKind[] = [
  'open', 'hill', 'forest', 'river', 'shoal', 'reef', 'asteroid', 'nebula',
];

const BACKGROUNDS: Record<RenderTheme, Record<DomainId, readonly [string, string, string]>> = {
  dark: {
    land: ['#2a3326', '#252e22', '#20281d'],
    naval: ['#0a2033', '#0d2940', '#081b2c'],
    space: ['#050814', '#070b1c', '#0a1024'],
  },
  paper: {
    land: ['#f6eedb', '#eee2c8', '#e2d3b3'],
    naval: ['#eaf2f6', '#dfeaf0', '#cfdfe8'],
    space: ['#f0ecf7', '#e5e0f0', '#d9d3e8'],
  },
};

function fillTerrain(
  base: TerrainStyle,
  overrides: Partial<Record<TerrainKind, TerrainStyle>>,
): Record<TerrainKind, TerrainStyle> {
  const result = {} as Record<TerrainKind, TerrainStyle>;
  for (const kind of TERRAIN_KINDS) {
    result[kind] = overrides[kind] ?? base;
  }
  return result;
}

const TERRAIN: Record<RenderTheme, Record<DomainId, Record<TerrainKind, TerrainStyle>>> = {
  dark: {
    land: fillTerrain(
      { fill: 'rgba(148, 163, 184, 0.18)', stroke: 'rgba(148, 163, 184, 0.35)' },
      {
        hill: { fill: 'rgba(130, 122, 86, 0.22)', stroke: 'rgba(204, 190, 140, 0.28)' },
        forest: { fill: 'rgba(28, 68, 38, 0.52)', stroke: 'rgba(74, 142, 88, 0.35)', detail: 'rgba(52, 108, 62, 0.65)' },
        river: { fill: 'rgba(34, 102, 148, 0.58)', stroke: 'rgba(125, 195, 232, 0.4)' },
      },
    ),
    naval: fillTerrain(
      { fill: 'rgba(148, 163, 184, 0.18)', stroke: 'rgba(148, 163, 184, 0.35)' },
      {
        shoal: { fill: 'rgba(42, 138, 152, 0.22)', stroke: 'rgba(100, 210, 220, 0.25)' },
        reef: { fill: 'rgba(120, 95, 72, 0.45)', stroke: 'rgba(220, 195, 160, 0.35)' },
        nebula: { fill: 'rgba(200, 225, 240, 0.12)', stroke: 'rgba(200, 225, 240, 0.2)' },
      },
    ),
    space: fillTerrain(
      { fill: 'rgba(148, 163, 184, 0.18)', stroke: 'rgba(148, 163, 184, 0.35)' },
      {
        asteroid: { fill: 'rgba(100, 116, 139, 0.22)', stroke: 'rgba(148, 163, 184, 0.35)' },
        nebula: { fill: 'rgba(124, 58, 237, 0.16)', stroke: 'rgba(168, 85, 247, 0.25)' },
      },
    ),
  },
  paper: {
    land: fillTerrain(
      { fill: 'rgba(120, 105, 85, 0.14)', stroke: 'rgba(120, 105, 85, 0.4)' },
      {
        hill: { fill: 'rgba(156, 126, 66, 0.24)', stroke: 'rgba(122, 94, 42, 0.55)' },
        forest: { fill: 'rgba(96, 140, 88, 0.42)', stroke: 'rgba(52, 102, 60, 0.6)', detail: 'rgba(44, 96, 54, 0.6)' },
        river: { fill: 'rgba(96, 152, 190, 0.55)', stroke: 'rgba(40, 98, 138, 0.7)' },
      },
    ),
    naval: fillTerrain(
      { fill: 'rgba(120, 105, 85, 0.14)', stroke: 'rgba(120, 105, 85, 0.4)' },
      {
        shoal: { fill: 'rgba(92, 168, 178, 0.38)', stroke: 'rgba(36, 110, 124, 0.6)' },
        reef: { fill: 'rgba(140, 110, 82, 0.48)', stroke: 'rgba(96, 72, 50, 0.65)' },
        nebula: { fill: 'rgba(130, 150, 190, 0.22)', stroke: 'rgba(90, 110, 160, 0.35)' },
      },
    ),
    space: fillTerrain(
      { fill: 'rgba(120, 115, 140, 0.18)', stroke: 'rgba(90, 84, 112, 0.45)' },
      {
        asteroid: { fill: 'rgba(130, 124, 140, 0.38)', stroke: 'rgba(84, 78, 98, 0.6)' },
        nebula: { fill: 'rgba(140, 110, 196, 0.28)', stroke: 'rgba(100, 74, 160, 0.45)' },
      },
    ),
  },
};

const MINIMAP_TERRAIN: Record<RenderTheme, Record<TerrainKind, string>> = {
  dark: {
    open: 'rgba(148, 163, 184, 0.18)',
    hill: 'rgba(202, 138, 4, 0.28)',
    forest: 'rgba(34, 197, 94, 0.28)',
    river: 'rgba(56, 189, 248, 0.30)',
    shoal: 'rgba(125, 211, 252, 0.22)',
    reef: 'rgba(148, 163, 184, 0.30)',
    asteroid: 'rgba(168, 162, 158, 0.35)',
    nebula: 'rgba(168, 85, 247, 0.25)',
  },
  paper: {
    open: 'rgba(120, 105, 85, 0.18)',
    hill: 'rgba(161, 98, 7, 0.35)',
    forest: 'rgba(47, 111, 62, 0.40)',
    river: 'rgba(37, 99, 235, 0.35)',
    shoal: 'rgba(14, 116, 144, 0.30)',
    reef: 'rgba(120, 95, 72, 0.42)',
    asteroid: 'rgba(100, 90, 80, 0.40)',
    nebula: 'rgba(109, 40, 217, 0.24)',
  },
};

export function getDomainPalette(
  domain: DomainId,
  theme: RenderTheme = currentTheme,
  factionPalette: FactionPaletteId | null = currentFactionPalette,
): DomainPalette {
  const dark = theme === 'dark';
  const land = domain === 'land';
  const naval = domain === 'naval';
  const bg = BACKGROUNDS[theme][domain];
  const textStroke = dark ? 'rgba(7, 13, 22, 0.85)' : 'rgba(252, 248, 238, 0.94)';
  const palette: DomainPalette = {
    domain,
    theme,
    backgroundTop: bg[0],
    backgroundMid: bg[1],
    backgroundBottom: bg[2],
    gridLine: dark
      ? land ? 'rgba(215, 224, 196, 0.06)' : naval ? 'rgba(130, 195, 235, 0.06)' : 'rgba(148, 163, 184, 0.06)'
      : land ? 'rgba(92, 72, 44, 0.14)' : naval ? 'rgba(44, 82, 110, 0.14)' : 'rgba(80, 70, 110, 0.10)',
    waveGlint: dark
      ? naval ? 'rgba(165, 220, 250, 0.07)' : 'rgba(255, 255, 255, 0.05)'
      : naval ? 'rgba(44, 92, 130, 0.10)' : 'rgba(255, 255, 255, 0.10)',
    starfield: dark ? 'rgba(226, 232, 240, 0.55)' : 'rgba(70, 60, 95, 0.5)',
    terrain: TERRAIN[theme][domain],
    terrainLabel: dark
      ? land ? 'rgba(236, 229, 216, 0.5)' : 'rgba(226, 232, 240, 0.5)'
      : land ? 'rgba(62, 48, 30, 0.78)' : naval ? 'rgba(34, 66, 88, 0.78)' : 'rgba(58, 50, 84, 0.78)',
    textStroke,
    nameplateStroke: dark ? 'rgba(6, 12, 20, 0.82)' : 'rgba(252, 248, 238, 0.94)',
    nameplateBlue: dark ? '#e0f2fe' : '#1e3a8a',
    nameplateBlueSelected: dark ? '#fde047' : '#92400e',
    nameplateRed: dark ? '#fca5a5' : '#991b1b',
    nameplateDead: dark ? '#94a3b8' : '#6b7280',
    nameplateBarBg: dark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 252, 244, 0.8)',
    floatingTextStroke: textStroke,
    offscreenArrow: dark ? '#f87171' : '#b91c1c',
    offscreenText: dark ? '#fca5a5' : '#991b1b',
    offscreenStroke: textStroke,
    worldBoundary: dark ? 'rgba(125, 211, 252, 0.5)' : 'rgba(74, 58, 36, 0.65)',
    safeMargin: dark ? 'rgba(125, 211, 252, 0.25)' : 'rgba(74, 58, 36, 0.35)',
    deploymentBlueFill: dark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(29, 78, 216, 0.10)',
    deploymentBlueStroke: dark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(29, 78, 216, 0.55)',
    deploymentBlueLabel: dark ? '#bae6fd' : '#1e3a8a',
    deploymentRedFill: dark ? 'rgba(248, 113, 113, 0.08)' : 'rgba(185, 28, 28, 0.10)',
    deploymentRedStroke: dark ? 'rgba(248, 113, 113, 0.55)' : 'rgba(185, 28, 28, 0.55)',
    deploymentRedLabel: dark ? '#fecaca' : '#991b1b',
    wavering: dark ? '#fb923c' : '#c2410c',
    minimapBackground: dark ? 'rgba(6, 12, 20, 0.78)' : 'rgba(250, 246, 236, 0.9)',
    minimapBorder: dark ? 'rgba(125, 211, 252, 0.55)' : 'rgba(92, 72, 44, 0.6)',
    minimapTerrain: MINIMAP_TERRAIN[theme],
    minimapViewportFill: dark ? 'rgba(226, 232, 240, 0.08)' : 'rgba(43, 38, 32, 0.06)',
    minimapViewportStroke: dark ? 'rgba(226, 232, 240, 0.85)' : 'rgba(43, 38, 32, 0.65)',
    minimapObjectiveFill: dark ? 'rgba(250, 204, 21, 0.14)' : 'rgba(180, 83, 9, 0.16)',
    minimapObjectiveStroke: dark ? 'rgba(250, 204, 21, 0.8)' : 'rgba(180, 83, 9, 0.85)',
    minimapSelected: dark ? '#fde047' : '#92400e',
    unitOutline: dark
      ? land ? '#e2e8f0' : naval ? '#1e293b' : '#e2e8f0'
      : land ? '#4b3f2e' : naval ? '#2f4a5c' : '#4a4460',
    unitOutlineSelected: dark ? '#fde047' : '#b45309',
    unitOutlineWarn: dark ? '#f59e0b' : '#c2410c',
    unitDetail: dark ? (land ? '#f8fafc' : '#e2e8f0') : '#3b3226',
    trailRgb: dark
      ? land ? '186, 168, 134' : naval ? '195, 232, 250' : '148, 163, 184'
      : land ? '120, 96, 66' : naval ? '70, 100, 125' : '110, 100, 130',
    rangeRing: dark ? 'rgba(125, 211, 252, 0.18)' : 'rgba(30, 64, 175, 0.28)',
    waypoint: dark ? '#facc15' : '#b45309',
    waypointDivision: dark ? '#38bdf8' : '#1d4ed8',
    waypointNumber: dark ? '#07131e' : '#fffdf8',
    targetLine: dark ? 'rgba(251, 191, 36, 0.65)' : 'rgba(180, 83, 9, 0.65)',
    targetBracket: dark ? '#fbbf24' : '#b45309',
  };
  return factionPalette ? applyFactionPaletteToDomain(palette, factionPalette) : palette;
}
