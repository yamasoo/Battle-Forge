/**
 * Generic faction-tinted UI & tactical map palette tokens.
 *
 * Inspired by LOGH3 SP's dual-faction bridge themes (blue-gold Empire vs.
 * crimson-bronze Alliance) and designed so both `src/logh3/` and Battle-Forge's
 * standard HUD/renderer (`src/render/theme.ts`) can adopt faction theming.
 */

export type FactionPaletteId = 'empire' | 'alliance';

export interface FactionUiPalette {
  id: FactionPaletteId;
  name: string;
  surface: string;
  surfaceDark: string;
  button: string;
  metal: string;
  ink: string;
  inkMuted: string;
  selected: string;
  selectedInk: string;
  primary: string;
  mapVoid: string;
  mapGrid: string;
  mapRoute: string;
  mapBorder: string;
  friendlyColor: string;
  enemyColor: string;
  radarBlip: string;
}

export const FACTION_PALETTES: Record<FactionPaletteId, FactionUiPalette> = {
  empire: {
    id: 'empire',
    name: '帝國藍金艦橋',
    surface: '#173f70',
    surfaceDark: '#0e2544',
    button: '#25578e',
    metal: '#82a4cb',
    ink: '#fff0c9',
    inkMuted: '#a9c1de',
    selected: '#bb8f36',
    selectedInk: '#182a43',
    primary: '#294f7a',
    mapVoid: '#0c203b',
    mapGrid: 'rgba(130, 164, 203, 0.14)',
    mapRoute: '#b99b5d',
    mapBorder: '#557eaa',
    friendlyColor: '#6ec6ff',
    enemyColor: '#ff7a6b',
    radarBlip: '#f6c85f',
  },
  alliance: {
    id: 'alliance',
    name: '同盟赤焰戰線',
    surface: '#4b3924',
    surfaceDark: '#241b16',
    button: '#7d5f35',
    metal: '#b99050',
    ink: '#ffedca',
    inkMuted: '#d4ba8f',
    selected: '#ed533b',
    selectedInk: '#ffffff',
    primary: '#b73d2e',
    mapVoid: '#1e1612',
    mapGrid: 'rgba(185, 144, 80, 0.14)',
    mapRoute: '#d7ac62',
    mapBorder: '#936d3c',
    friendlyColor: '#ff8a5b',
    enemyColor: '#6eb5ff',
    radarBlip: '#ffd166',
  },
};

export function getFactionPalette(id: FactionPaletteId): FactionUiPalette {
  return FACTION_PALETTES[id];
}
