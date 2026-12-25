export type DockMode = 'full' | 'compact' | 'collapsed';

const DOCK_STORAGE_KEY = 'bf_dock_mode';

const DOCK_ORDER: readonly DockMode[] = ['compact', 'collapsed', 'full'];

export function isDockMode(value: unknown): value is DockMode {
  return value === 'full' || value === 'compact' || value === 'collapsed';
}

export function nextDockMode(current: DockMode): DockMode {
  const idx = DOCK_ORDER.indexOf(current);
  return DOCK_ORDER[(idx + 1) % DOCK_ORDER.length];
}

export function dockModeLabel(mode: DockMode): string {
  if (mode === 'full') return '完整';
  if (mode === 'compact') return '精簡';
  return '收合';
}

export function loadDockMode(storage?: Pick<Storage, 'getItem'> | null): DockMode {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(DOCK_STORAGE_KEY);
    return isDockMode(raw) ? raw : 'compact';
  } catch {
    return 'compact';
  }
}

export function saveDockMode(mode: DockMode, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(DOCK_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}
