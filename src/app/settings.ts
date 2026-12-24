export interface GameSettings {
  volume: number;
  muted: boolean;
  slowMoOnKill: boolean;
  autoPauseOnMajor: boolean;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  volume: 0.6,
  muted: false,
  slowMoOnKill: true,
  autoPauseOnMajor: true,
};

export const SETTINGS_STORAGE_KEY = 'battle_forge_game_settings_v1';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export function normalizeGameSettings(raw: unknown): GameSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const volume = typeof source.volume === 'number' && Number.isFinite(source.volume)
    ? clamp01(source.volume)
    : DEFAULT_GAME_SETTINGS.volume;
  const bool = (key: keyof GameSettings): boolean =>
    typeof source[key] === 'boolean' ? (source[key] as boolean) : (DEFAULT_GAME_SETTINGS[key] as boolean);
  return {
    volume,
    muted: bool('muted'),
    slowMoOnKill: bool('slowMoOnKill'),
    autoPauseOnMajor: bool('autoPauseOnMajor'),
  };
}

export function loadGameSettings(): GameSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_GAME_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return normalizeGameSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveGameSettings(settings: GameSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalizeGameSettings(settings)));
  } catch {
    // Storage may be unavailable or full; settings simply stay session-local.
  }
}
