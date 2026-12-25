import { describe, expect, it } from 'vitest';
import { parseReplayParams } from '../src/app/replay';
import { dockModeLabel, loadDockMode, nextDockMode, saveDockMode } from '../src/ui/dockState';
import { resolveActionKey } from '../src/ui/input';
import { STUDIO_WATCHDOG_SECONDS } from '../src/studio/jobsPanel';
import {
  buildRuntimePreviewUrl,
  DEFAULT_SERVICE_ENDPOINTS,
  loadServiceEndpoints,
  parseStudioHash,
  saveServiceEndpoints,
} from '../src/studio/services';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Stage A: Collapsible Bottom Dock State & Shortcut', () => {
  it('cycles compact -> collapsed -> full -> compact', () => {
    expect(nextDockMode('compact')).toBe('collapsed');
    expect(nextDockMode('collapsed')).toBe('full');
    expect(nextDockMode('full')).toBe('compact');
  });

  it('persists dock mode in storage and defaults to compact', () => {
    const store = memoryStorage();
    expect(loadDockMode(store)).toBe('compact');
    saveDockMode('collapsed', store);
    expect(loadDockMode(store)).toBe('collapsed');
    expect(dockModeLabel('collapsed')).toBe('收合');
    expect(dockModeLabel('compact')).toBe('精簡');
    expect(dockModeLabel('full')).toBe('完整');
  });

  it('binds KeyC to toggle_dock action', () => {
    expect(resolveActionKey('c', 'KeyC')).toBe('toggle_dock');
  });
});

describe('Stage B: Studio Hash Router, Endpoints & 180s Watchdog', () => {
  it('parses Studio hash routes cleanly with overview fallback', () => {
    expect(parseStudioHash('')).toBe('overview');
    expect(parseStudioHash('#/')).toBe('overview');
    expect(parseStudioHash('#/units')).toBe('units');
    expect(parseStudioHash('#/weapons?filter=shell')).toBe('weapons');
    expect(parseStudioHash('#/preview/')).toBe('preview');
    expect(parseStudioHash('#/unknown')).toBe('overview');
  });

  it('builds relative Runtime preview URL compatible with parseReplayParams', () => {
    const url = buildRuntimePreviewUrl('land', 'land_waterloo_ref', 42);
    const query = url.slice(url.indexOf('?'));
    expect(parseReplayParams(query)).toEqual({
      domain: 'land',
      scenarioId: 'land_waterloo_ref',
      seed: 42,
    });
    expect(parseReplayParams('?domain=space&scenario=space_belt_skirmish&seed=7')).toEqual({
      domain: 'space',
      scenarioId: 'space_belt_skirmish',
      seed: 7,
    });
  });

  it('saves and loads TX Suite service endpoints', () => {
    const store = memoryStorage();
    expect(loadServiceEndpoints(store)).toEqual(DEFAULT_SERVICE_ENDPOINTS);
    saveServiceEndpoints(
      {
        portalUrl: 'http://127.0.0.1:9000',
        nsUrl: 'http://127.0.0.1:9001',
        vnUrl: 'http://127.0.0.1:9002',
        asUrl: 'http://127.0.0.1:9003',
        csUrl: 'http://127.0.0.1:9004',
      },
      store,
    );
    expect(loadServiceEndpoints(store).nsUrl).toBe('http://127.0.0.1:9001');
    expect(loadServiceEndpoints(store).portalUrl).toBe('http://127.0.0.1:9000');
  });

  it('sets baseline watchdog timer to 180 seconds', () => {
    expect(STUDIO_WATCHDOG_SECONDS).toBe(180);
  });
});
