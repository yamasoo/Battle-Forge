import type { CampaignSpec } from '../types';

export interface ChapterClearRecord {
  wins: number;
  bestStars: number;
  lastPlayedAt: string;
}

export interface CampaignProgress {
  completed: Record<string, ChapterClearRecord>;
}

const PREFIX = 'bf.campaign.progress.v1.';

export function loadCampaignProgress(
  campaignId: string,
  storage?: Pick<Storage, 'getItem'> | null,
): CampaignProgress {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(`${PREFIX}${campaignId}`);
    if (!raw) return { completed: {} };
    const parsed = JSON.parse(raw) as Partial<CampaignProgress>;
    if (!parsed || typeof parsed.completed !== 'object' || parsed.completed === null) {
      return { completed: {} };
    }
    return { completed: parsed.completed };
  } catch {
    return { completed: {} };
  }
}

export function saveCampaignProgress(
  campaignId: string,
  progress: CampaignProgress,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(`${PREFIX}${campaignId}`, JSON.stringify(progress));
  } catch {
    // ignore storage errors
  }
}

export function isChapterUnlocked(
  campaign: CampaignSpec,
  chapterId: string,
  progress: CampaignProgress,
): boolean {
  const chapter = campaign.chapters.find((c) => c.id === chapterId);
  if (!chapter) return false;
  if (!chapter.unlockAfter || chapter.unlockAfter.length === 0) return true;
  return chapter.unlockAfter.every((reqId) => (progress.completed[reqId]?.wins ?? 0) > 0);
}

export function recordChapterVictory(
  campaignId: string,
  chapterId: string,
  stars: number,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): CampaignProgress {
  const progress = loadCampaignProgress(campaignId, storage);
  const prev = progress.completed[chapterId];
  const clampedStars = Math.max(0, Math.min(3, Math.round(stars)));
  progress.completed[chapterId] = {
    wins: (prev?.wins ?? 0) + 1,
    bestStars: Math.max(prev?.bestStars ?? 0, clampedStars),
    lastPlayedAt: new Date().toISOString(),
  };
  saveCampaignProgress(campaignId, progress, storage);
  return progress;
}

export function resetCampaignProgress(
  campaignId: string,
  storage?: Pick<Storage, 'removeItem'> | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.removeItem(`${PREFIX}${campaignId}`);
  } catch {
    // ignore storage errors
  }
}
