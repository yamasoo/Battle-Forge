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
