/** Keyboard hints shared by the HUD buttons and the input controller. */
export const SHORTCUT_HINTS = {
  pause: 'Space',
  speed: 'B',
  nextUnit: 'Tab',
  follow: 'F',
  overview: 'Home',
  pan: 'WASD／方向鍵',
  zoom: '+／-',
  division: 'V',
  divisionFormation: 'Q／E',
  waypoint: 'T',
  ai: 'G',
  holdFire: 'H',
  stance: 'X',
  clearWaypoints: 'R',
  clearTarget: 'Del',
  toggleDock: 'C',
} as const;

export type ShortcutHintId = keyof typeof SHORTCUT_HINTS;

export function withHint(label: string, id: ShortcutHintId): string {
  return `${label} [${SHORTCUT_HINTS[id]}]`;
}