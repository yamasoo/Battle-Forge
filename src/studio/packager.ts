import type { DataPack } from '../types';
import { buildBfPackArchive } from '../engine/bfpack';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadBfPack(pack: DataPack): { filename: string; bytes: number } {
  const { bytes } = buildBfPackArchive(pack);
  const filename = `battle-forge-${pack.rules.domain}.bfpack`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  triggerDownload(new Blob([copy], { type: 'application/octet-stream' }), filename);
  return { filename, bytes: bytes.length };
}

export async function downloadServerExport(
  kind: 'single-html' | 'offline-zip' | 'portable-zip',
  pack: DataPack,
): Promise<{ ok: boolean; filename?: string; error?: string }> {
  const endpoint =
    kind === 'single-html'
      ? './api/export/single-html'
      : kind === 'portable-zip'
        ? './api/export/portable-zip'
        : './api/export/offline-zip';
  const ext = kind === 'single-html' ? 'html' : 'zip';
  const suffix = kind === 'single-html' ? 'offline' : kind === 'portable-zip' ? 'portable' : 'runtime';
  const filename = `battle-forge-${pack.rules.domain}-${suffix}.${ext}`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack, filename: filename.replace(/\.[^.]+$/, '') }),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      return {
        ok: false,
        error: `伺服器回應 ${res.status}${msg ? `：${msg.slice(0, 120)}` : ''}`,
      };
    }
    const blob = await res.blob();
    triggerDownload(blob, filename);
    return { ok: true, filename };
  } catch {
    return {
      ok: false,
      error: '未偵測到本機工坊伺服器，請透過 start-studio.bat 啟動以使用此打包功能。',
    };
  }
}

export interface ExportPreflight {
  estimatedBytes: number;
  inlined: number;
  missing: string[];
  needsService: string[];
  external: string[];
  localOnlyStripped: number;
}

/** Ask the Studio server what an export of `pack` will contain and what it will lack. */
export async function fetchExportPreflight(pack: DataPack): Promise<ExportPreflight | null> {
  try {
    const res = await fetch('./api/export/preflight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack }),
    });
    if (!res.ok) return null;
    return (await res.json()) as ExportPreflight;
  } catch {
    return null;
  }
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/** Plain-language list of problems found by the preflight, or [] if there are none. */
export function describePreflightProblems(pf: ExportPreflight): string[] {
  const short = (u: string) => decodeURIComponent(u).replace(/^.*[/?=]/, '').slice(0, 60) || u.slice(0, 60);
  const out: string[] = [];
  if (pf.missing.length) out.push(`找不到檔案，匯出後會缺（${pf.missing.length}）：${pf.missing.slice(0, 4).map(short).join('、')}`);
  if (pf.needsService.length) out.push(`Audio Studio 曲目（${pf.needsService.length}）：匯出時 Audio Studio 必須開著才能內嵌，否則會缺`);
  if (pf.external.length) out.push(`外部網址素材（${pf.external.length}）：玩家要連上網路才看得到／聽得到`);
  return out;
}
