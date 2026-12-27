import type { AssetRef, DataPack } from '../types';
import type { StudioServiceEndpoints } from './services';

export type BgmSlot = 'menu' | 'deploy' | 'battle' | 'climax' | 'victory' | 'defeat';

export const BGM_SLOT_LABELS: Record<BgmSlot, string> = {
  menu: '選單／待機',
  deploy: '開戰部署',
  battle: '常態交戰',
  climax: '決戰高潮',
  victory: '勝利結算',
  defeat: '戰敗結算',
};

export interface ServiceProbeResult {
  online: boolean;
  url: string;
  count: number;
  error: string;
}

export interface SuiteStatusResponse {
  ok: boolean;
  services: Record<'portal' | 'ns' | 'vn' | 'as' | 'cs', ServiceProbeResult>;
}

export interface NsBookBrief {
  id: string;
  name: string;
  lang: string;
  chaptersWritten: number;
  chaptersPlanned: number;
  chars: number;
  isBook: boolean;
}

export interface CsKbBrief {
  id: string;
  name: string;
  description: string;
  filesCount: number;
  chunksCount: number;
}

export interface VnBookBrief {
  bookId: string;
  displayName: string;
  sourceDir: string;
  chapters: number;
  reviewed: number;
}

export interface VnLibraryBrief {
  dirName: string;
  visualCards: number;
}

export interface AsSongBrief {
  id: string;
  title: string;
  rawTitle?: string;
  duration: number;
  tags: string[];
  hasFinal?: boolean;
  playable?: boolean;
  audioPath: string;
  proxyAudioUrl: string;
}

async function postJson<T>(url: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSuiteStatus(
  endpoints: StudioServiceEndpoints,
): Promise<SuiteStatusResponse | null> {
  return postJson<SuiteStatusResponse>('./api/integrations/status', endpoints);
}

export async function fetchNsBooks(
  nsUrl: string,
): Promise<{ online: boolean; books: NsBookBrief[]; error?: string }> {
  const data = await postJson<{ online?: boolean; books?: NsBookBrief[]; error?: string }>(
    './api/integrations/ns-books',
    { baseUrl: nsUrl },
  );
  if (!data) return { online: false, books: [], error: '未連線至本機工坊伺服器' };
  return { online: Boolean(data.online), books: data.books ?? [], error: data.error };
}

export async function fetchNsBookContext(
  nsUrl: string,
  bookId: string,
): Promise<{ ok: boolean; context: string; sources: string[]; error?: string }> {
  const data = await postJson<{
    ok?: boolean;
    context?: string;
    sources?: string[];
    error?: string;
  }>('./api/integrations/ns-book-context', { baseUrl: nsUrl, bookId });
  if (!data) return { ok: false, context: '', sources: [], error: '未連線至本機工坊伺服器' };
  return {
    ok: Boolean(data.ok),
    context: data.context ?? '',
    sources: data.sources ?? [],
    error: data.error,
  };
}

export async function fetchCsKbs(
  csUrl: string,
): Promise<{ online: boolean; kbs: CsKbBrief[]; error?: string }> {
  const data = await postJson<{ online?: boolean; kbs?: CsKbBrief[]; error?: string }>(
    './api/integrations/cs-kbs',
    { baseUrl: csUrl },
  );
  if (!data) return { online: false, kbs: [], error: '未連線至本機工坊伺服器' };
  return { online: Boolean(data.online), kbs: data.kbs ?? [], error: data.error };
}

export async function fetchCsContext(
  csUrl: string,
  query = '',
  kbId = '',
): Promise<{ ok: boolean; context: string; sources: string[]; error?: string }> {
  const data = await postJson<{
    ok?: boolean;
    context?: string;
    sources?: string[];
    error?: string;
  }>('./api/integrations/cs-context', { baseUrl: csUrl, query, kbId, collection: kbId });
  if (!data) return { ok: false, context: '', sources: [], error: '未連線至本機工坊伺服器' };
  return {
    ok: Boolean(data.ok),
    context: data.context ?? '',
    sources: data.sources ?? [],
    error: data.error,
  };
}

export async function fetchVnBooks(
  vnUrl: string,
): Promise<{ online: boolean; books: VnBookBrief[]; library: VnLibraryBrief[]; error?: string }> {
  const data = await postJson<{
    online?: boolean;
    books?: VnBookBrief[];
    library?: VnLibraryBrief[];
    error?: string;
  }>('./api/integrations/vn-books', { baseUrl: vnUrl });
  if (!data) return { online: false, books: [], library: [], error: '未連線至本機工坊伺服器' };
  return {
    online: Boolean(data.online),
    books: data.books ?? [],
    library: data.library ?? [],
    error: data.error,
  };
}

export async function fetchAsSongs(
  asUrl: string,
): Promise<{ online: boolean; songs: AsSongBrief[]; error?: string }> {
  const data = await postJson<{ online?: boolean; songs?: AsSongBrief[]; error?: string }>(
    './api/integrations/as-songs',
    { baseUrl: asUrl },
  );
  if (!data) return { online: false, songs: [], error: '未連線至本機工坊伺服器' };
  return { online: Boolean(data.online), songs: data.songs ?? [], error: data.error };
}

/**
 * Pure helper: bind an Audio Studio song to a DataPack BGM slot (pack default or per-scenario)
 * and register it in `pack.assets`.
 */
export function bindAsSongToPack(
  pack: DataPack,
  song: AsSongBrief,
  slot: BgmSlot,
  targetScenarioId?: string,
): AssetRef {
  const safeId = `as_bgm_${song.id.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
  const ref: AssetRef = {
    id: safeId,
    kind: 'bgm',
    // Prefer same-origin Studio proxy URL so browser Audio() plays without cross-port 404/CORS
    uri: song.proxyAudioUrl || song.audioPath || `/api/songs/${song.id}/audio`,
    source: 'as',
    label: song.title,
  };
  pack.assets = { ...(pack.assets ?? {}), [safeId]: ref };
  if (targetScenarioId && targetScenarioId !== 'default' && slot !== 'menu') {
    const prevMap = pack.presentation?.scenarioBgm ?? {};
    pack.presentation = {
      ...(pack.presentation ?? {}),
      scenarioBgm: {
        ...prevMap,
        [targetScenarioId]: {
          ...(prevMap[targetScenarioId] ?? {}),
          [slot]: safeId,
        },
      },
    };
  } else {
    pack.presentation = {
      ...(pack.presentation ?? {}),
      bgm: {
        ...(pack.presentation?.bgm ?? {}),
        [slot]: safeId,
      },
    };
  }
  return ref;
}

/**
 * Pure helper: register a Novel Studio book as an editable TermPack reference in `pack.termPacks`.
 */
export function registerNsBookTermPack(
  pack: DataPack,
  bookId: string,
  bookTitle: string,
): string {
  const tpId = `ns_${bookId.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'book'}`;
  pack.termPacks = {
    ...(pack.termPacks ?? {}),
    [tpId]: {
      id: tpId,
      name: `${bookTitle}（NS 設定名詞包）`,
      factions: pack.termPacks?.[tpId]?.factions ?? { blue: '我方主力', red: '敵方勢力' },
      ui: pack.termPacks?.[tpId]?.ui ?? {},
    },
  };
  pack.presentation = {
    ...(pack.presentation ?? {}),
    termPackId: tpId,
  };
  return tpId;
}

/**
 * Pure helper: register a VN asset reference into `pack.assets`.
 */
export function registerVnAssetRef(
  pack: DataPack,
  bookId: string,
  displayName: string,
): AssetRef {
  const assetId = `vn_book_${bookId.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'work'}`;
  const ref: AssetRef = {
    id: assetId,
    kind: 'portrait',
    uri: `vn://books/${bookId}`,
    source: 'vn',
    label: `${displayName}（T2VN 素材庫）`,
  };
  pack.assets = { ...(pack.assets ?? {}), [assetId]: ref };
  return ref;
}
