/**
 * Ask the Battle Forge server to build one double-clickable HTML that plays a
 * 群雄劇本工坊 scenario (`rtk`) or a 戰棋工坊 work (`srpg`), then download it.
 * Returns an error message for the user, or null when the download started.
 */
export async function exportGameHtml(kind: 'rtk' | 'srpg', bundle: unknown, name: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const filename = name.replace(/[\\/:*?"<>|]/g, '_').trim() || `battle-forge-${kind}`;
  let res: Response;
  try {
    res = await fetchImpl('./api/export/game-html', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, bundle, filename }),
    });
  } catch {
    return '連不上 Battle Forge 伺服器。單檔匯出要用 start 啟動的伺服器開啟工坊（不是 npm run dev）。';
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = String(((await res.json()) as { detail?: unknown }).detail ?? '');
    } catch {
      /* not JSON */
    }
    if (res.status === 404) return '這個伺服器版本沒有單檔匯出功能，請更新後重新啟動。';
    if (res.status === 503) return `還沒有打包好的遊戲頁面，請先執行 npm run build。${detail ? `（${detail}）` : ''}`;
    return `匯出失敗（${res.status}）${detail ? `：${detail}` : ''}`;
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return null;
}
