import type { DomainId } from '../types';

export interface ReplayParams {
  domain: DomainId;
  scenarioId: string;
  seed: number;
}

const DOMAINS: DomainId[] = ['naval', 'land', 'space'];

export function parseReplayParams(search: string): ReplayParams | null {
  const params = new URLSearchParams(search);
  const scenario = params.get('scenario');
  const seedRaw = params.get('seed');
  if (!scenario || !seedRaw) return null;
  const seed = Number(seedRaw);
  if (!Number.isFinite(seed)) return null;

  const domainParam = params.get('domain');
  if (domainParam && DOMAINS.includes(domainParam as DomainId) && !scenario.includes(':')) {
    return { domain: domainParam as DomainId, scenarioId: scenario, seed: Math.trunc(seed) };
  }

  const [domain, ...rest] = scenario.split(':');
  const scenarioId = rest.join(':');
  if (!DOMAINS.includes(domain as DomainId) || !scenarioId) return null;
  return { domain: domain as DomainId, scenarioId, seed: Math.trunc(seed) };
}

export function buildReplaySearch(domain: DomainId, scenarioId: string, seed: number): string {
  return `scenario=${encodeURIComponent(`${domain}:${scenarioId}`)}&seed=${Math.trunc(seed)}`;
}

export function buildReplayUrl(baseUrl: string, domain: DomainId, scenarioId: string, seed: number): string {
  const base = baseUrl.split(/[?#]/)[0];
  return `${base}?${buildReplaySearch(domain, scenarioId, seed)}`;
}
