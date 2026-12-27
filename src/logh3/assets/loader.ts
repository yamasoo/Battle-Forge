import type { Logh3FactionId, Logh3OwnerId } from '../types';
import { portraitAssetPath, shipAssetPath } from './manifest';

export type Logh3AssetStatus = 'idle' | 'loading' | 'loaded' | 'missing';

export type Logh3VfxKind =
  | 'beam'
  | 'missile'
  | 'fighter'
  | 'fortress_beam'
  | 'shield'
  | 'explosion';

export interface Logh3AssetProbeSummary {
  loaded: number;
  missing: number;
  pending: number;
}

/**
 * Zero-config dynamic asset loader for `/assets/logh3/*`.
 *
 * Probes and caches user-generated drop-in images (portraits, ship sprites,
 * planets/fortresses, cut-in backdrops, backgrounds) and custom BGM/SFX audio
 * files. Whenever a file is missing, it caches `null` so callers seamlessly
 * fall back to text badges, procedural Canvas VFX, and CC0 BGM without
 * repeating 404 requests.
 */
export class Logh3AssetLoader {
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly status = new Map<string, Logh3AssetStatus>();
  private readonly audioAvailable = new Map<string, boolean>();
  private readonly baseUrl: string;
  private onAssetLoaded?: () => void;

  constructor(baseUrl = '', onAssetLoaded?: () => void) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.onAssetLoaded = onAssetLoaded;
  }

  public setOnAssetLoaded(cb?: () => void): void {
    this.onAssetLoaded = cb;
  }

  private resolveUrl(relPath: string): string {
    const clean = relPath.startsWith('/') ? relPath : `/${relPath}`;
    return `${this.baseUrl}${clean}`;
  }

  /**
   * Synchronously return a loaded `HTMLImageElement` if ready, or kick off a
   * one-time background load and return `null` until available.
   */
  public getImage(relPath: string): HTMLImageElement | null {
    const url = this.resolveUrl(relPath);
    const st = this.status.get(url);
    if (st === 'loaded') return this.images.get(url) ?? null;
    if (st === 'missing' || st === 'loading') return null;

    // Headless / Node environment without Image constructor
    if (typeof Image === 'undefined') {
      this.status.set(url, 'missing');
      this.images.set(url, null);
      return null;
    }

    this.status.set(url, 'loading');
    const img = new Image();
    img.onload = () => {
      this.status.set(url, 'loaded');
      this.images.set(url, img);
      this.onAssetLoaded?.();
    };
    img.onerror = () => {
      this.status.set(url, 'missing');
      this.images.set(url, null);
    };
    img.src = url;
    return null;
  }

  public getDefaultAdmiralPortrait(faction: Logh3FactionId): HTMLImageElement | null {
    const fallbackPath =
      faction === 0
        ? '/assets/logh3/portraits/admiral_default_empire.png'
        : '/assets/logh3/portraits/admiral_default_alliance.png';
    return this.getImage(fallbackPath);
  }

  public getAdmiralPortrait(admiralId: number, faction: Logh3FactionId): HTMLImageElement | null {
    const specific = this.getImage(portraitAssetPath(admiralId));
    if (specific) return specific;
    return this.getDefaultAdmiralPortrait(faction);
  }

  public getShipSprite(faction: Logh3FactionId, shipCode: string): HTMLImageElement | null {
    return this.getImage(shipAssetPath(faction, shipCode));
  }

  public getSiteSprite(isFortress: boolean, owner: Logh3OwnerId, name = ''): HTMLImageElement | null {
    if (isFortress) {
      const path = name.includes('禿鷹') || name.toLowerCase().includes('geier')
        ? '/assets/logh3/battle/fortress_geiersburg.png'
        : '/assets/logh3/battle/fortress_iserlohn.png';
      return this.getImage(path);
    }
    const path =
      owner === 0
        ? '/assets/logh3/battle/planet_empire.png'
        : owner === 1
          ? '/assets/logh3/battle/planet_alliance.png'
          : '/assets/logh3/battle/planet_neutral.png';
    return this.getImage(path);
  }

  public getCutinSprite(
    kind: 'attack' | 'defend' | 'fortress_gun',
    faction: Logh3FactionId,
  ): HTMLImageElement | null {
    const stem =
      kind === 'fortress_gun'
        ? '/assets/logh3/cutin/cutin_fortress_gun'
        : `/assets/logh3/cutin/cutin_${kind}_${faction === 0 ? 'empire' : 'alliance'}`;
    // Prefer high-res .jpg if available; fall back to .png only if .jpg is missing
    const jpgUrl = this.resolveUrl(`${stem}.jpg`);
    const jpgStatus = this.status.get(jpgUrl);
    if (jpgStatus === 'loaded') {
      return this.images.get(jpgUrl) ?? null;
    }
    if (jpgStatus !== 'missing') {
      // Trigger .jpg load (or wait while loading)
      const img = this.getImage(`${stem}.jpg`);
      if (img) return img;
      // If headless/sync missing after getImage(), fall through to .png
      if (this.status.get(jpgUrl) !== 'missing') return null;
    }
    return this.getImage(`${stem}.png`);
  }

  public getVfxSprite(kind: Logh3VfxKind): HTMLImageElement | null {
    return this.getImage(`/assets/logh3/vfx/vfx_${kind}.png`);
  }

  public getTacticalBackground(): HTMLImageElement | null {
    return this.getImage('/assets/logh3/bg/bg_tactical_space.jpg');
  }

  public getStrategyBackground(): HTMLImageElement | null {
    return this.getImage('/assets/logh3/bg/bg_strategy_galaxy.jpg');
  }

  /** Probe whether a drop-in audio file exists via HEAD (cached). */
  public async probeAudio(relPath: string): Promise<string | null> {
    const url = this.resolveUrl(relPath);
    if (this.audioAvailable.has(url)) {
      return this.audioAvailable.get(url) ? url : null;
    }
    if (typeof fetch !== 'function') {
      this.audioAvailable.set(url, false);
      return null;
    }
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ok = res.ok && !(res.headers.get('content-type') ?? '').includes('text/html');
      this.audioAvailable.set(url, ok);
      return ok ? url : null;
    } catch {
      this.audioAvailable.set(url, false);
      return null;
    }
  }

  public getSummary(): Logh3AssetProbeSummary {
    let loaded = 0;
    let missing = 0;
    let pending = 0;
    for (const st of this.status.values()) {
      if (st === 'loaded') loaded += 1;
      else if (st === 'missing') missing += 1;
      else if (st === 'loading') pending += 1;
    }
    return { loaded, missing, pending };
  }
}
