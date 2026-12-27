import type { DomainId } from '../types';

export type StudioRouteId =
  | 'overview'
  | 'wizard'
  | 'strategic'
  | 'strategic-map'
  | 'strategic-regions'
  | 'strategic-commanders'
  | 'strategic-scenarios'
  | 'strategic-ai'
  | 'campaigns'
  | 'scenarios'
  | 'deploy'
  | 'commanders'
  | 'units'
  | 'weapons'
  | 'media'
  | 'rules'
  | 'writer'
  | 'shared'
  | 'catalog'
  | 'preview'
  | 'export'
  | 'settings';

export interface StudioServiceEndpoints {
  portalUrl: string;
  nsUrl: string;
  vnUrl: string;
  asUrl: string;
  csUrl: string;
  comfyUrl?: string;
}

const ENDPOINTS_KEY = 'bf.studio.endpoints.v1';

export const DEFAULT_SERVICE_ENDPOINTS: StudioServiceEndpoints = {
  portalUrl: 'http://127.0.0.1:8700',
  nsUrl: 'http://127.0.0.1:8765',
  vnUrl: 'http://127.0.0.1:7866',
  asUrl: 'http://127.0.0.1:8030',
  csUrl: 'http://127.0.0.1:8020',
  comfyUrl: 'http://127.0.0.1:8188',
};

export function loadServiceEndpoints(storage?: Pick<Storage, 'getItem'> | null): StudioServiceEndpoints {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(ENDPOINTS_KEY);
    if (!raw) return { ...DEFAULT_SERVICE_ENDPOINTS };
    const parsed = JSON.parse(raw) as Partial<StudioServiceEndpoints>;
    return {
      portalUrl: parsed.portalUrl || DEFAULT_SERVICE_ENDPOINTS.portalUrl,
      nsUrl: parsed.nsUrl || DEFAULT_SERVICE_ENDPOINTS.nsUrl,
      vnUrl: parsed.vnUrl || DEFAULT_SERVICE_ENDPOINTS.vnUrl,
      asUrl: parsed.asUrl || DEFAULT_SERVICE_ENDPOINTS.asUrl,
      csUrl: parsed.csUrl || DEFAULT_SERVICE_ENDPOINTS.csUrl,
      comfyUrl: parsed.comfyUrl || DEFAULT_SERVICE_ENDPOINTS.comfyUrl,
    };
  } catch {
    return { ...DEFAULT_SERVICE_ENDPOINTS };
  }
}

export function saveServiceEndpoints(
  endpoints: StudioServiceEndpoints,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(ENDPOINTS_KEY, JSON.stringify(endpoints));
  } catch {
    // ignore
  }
}

export function parseStudioHash(hash: string): StudioRouteId {
  const clean = hash.replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');
  switch (clean) {
    case '':
    case 'overview':
      return 'overview';
    case 'wizard':
      return 'wizard';
    case 'strategic':
      return 'strategic-map';
    case 'strategic-map':
      return 'strategic-map';
    case 'strategic-regions':
      return 'strategic-regions';
    case 'strategic-commanders':
      return 'strategic-commanders';
    case 'strategic-scenarios':
      return 'strategic-scenarios';
    case 'strategic-ai':
      return 'strategic-ai';
    case 'campaigns':
      return 'campaigns';
    case 'scenarios':
      return 'scenarios';
    case 'deploy':
      return 'deploy';
    case 'commanders':
      return 'commanders';
    case 'units':
      return 'units';
    case 'weapons':
      return 'weapons';
    case 'media':
      return 'media';
    case 'shared':
      return 'shared';
    case 'rules':
      return 'rules';
    case 'writer':
      return 'writer';
    case 'catalog':
      return 'catalog';
    case 'preview':
      return 'preview';
    case 'export':
      return 'export';
    case 'settings':
      return 'settings';
    default:
      return 'overview';
  }
}

export function buildRuntimePreviewUrl(domain: DomainId, scenarioId: string, seed = 2026): string {
  const params = new URLSearchParams({
    scenario: `${domain}:${scenarioId}`,
    seed: String(Math.trunc(seed)),
  });
  return `./index.html?${params.toString()}`;
}
