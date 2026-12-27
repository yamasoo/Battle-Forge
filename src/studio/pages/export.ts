/**
 * Studio page: 驗證與打包匯出.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { getDataPack } from '../../data';
import { isZipBytes, readBfPackArchive } from '../../engine/bfpack';
import { CURRENT_PACK_FORMAT_VERSION, clearPackOverride, cloneDataPack, parseDataPack } from '../../engine/forgeStore';
import type { DataPack } from '../../types';
import { h } from '../../ui/dom';
import type { StudioPageContext } from './context';

export function renderExport(ctx: StudioPageContext): void {
    const area = h('textarea', {
      className: 'textarea',
      value: JSON.stringify(ctx.pack, null, 2),
    }) as HTMLTextAreaElement;

    const fileInput = h('input', {
      type: 'file',
      accept: '.bfpack,.zip,.json',
      style: { display: 'none' },
      onChange: async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const buf = new Uint8Array(await file.arrayBuffer());
          let parsedPack: DataPack | null = null;
          let errors: string[] = [];
          if (isZipBytes(buf) || file.name.toLowerCase().endsWith('.bfpack')) {
            const res = readBfPackArchive(buf);
            parsedPack = res.pack;
            errors = res.errors;
          } else {
            const text = new TextDecoder('utf-8').decode(buf);
            const res = parseDataPack(JSON.parse(text));
            parsedPack = res.pack;
            errors = res.errors;
          }
          if (!parsedPack || errors.length > 0) {
            ctx.jobs.record('匯入資料包檔', 'err', errors.join('；') || '資料包無效');
            ctx.studioToast(`匯入失敗：${errors[0] ?? '資料包無效'}`);
            return;
          }
          ctx.pack = parsedPack;
          ctx.currentDomain = ctx.pack.rules.domain;
          ctx.domainSelect.value = ctx.currentDomain;
          ctx.persistPack();
          ctx.jobs.record('匯入資料包檔', 'ok', `已載入 ${file.name}（${ctx.pack.rules.title}）`);
          ctx.studioToast(`已成功載入 ${file.name}`);
          ctx.renderCurrentRoute();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          ctx.jobs.record('匯入資料包檔', 'err', msg);
          ctx.studioToast(`讀取失敗：${msg}`);
        }
      },
    }) as HTMLInputElement;

    const formatVer = ctx.pack.formatVersion ?? `${CURRENT_PACK_FORMAT_VERSION}（匯出時自動補齊）`;
    const campaignCount = ctx.pack.campaigns?.length ?? 0;
    const assetCount = Object.keys(ctx.pack.assets ?? {}).length;
    const termPackCount = Object.keys(ctx.pack.termPacks ?? {}).length;

    ctx.shell.viewEl.append(
      h('div', { className: 'page-head' }, h('h1', { className: 'page-title' }, '資料驗證與打包匯出')),
      h(
        'div',
        { className: 'card' },
        h('div', { className: 'card-title' }, '打包規格與離線發布（純 Runtime，不含工坊與金鑰）'),
        h(
          'div',
          { className: 'kv-grid', style: { marginBottom: '12px' } },
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '封包格式版本'), h('span', { className: 'kv-val' }, formatVer)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '連續戰役數'), h('span', { className: 'kv-val' }, `${campaignCount} 個`)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, '名詞包／資產'), h('span', { className: 'kv-val' }, `${termPackCount} / ${assetCount}`)),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Skin 樣式'), h('span', { className: 'kv-val' }, ctx.pack.presentation?.skin ?? 'default')),
        ),
        fileInput,
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h('button', { className: 'btn btn-sm', onClick: ctx.runValidate }, '✓ 執行契約驗證'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: ctx.exportBfPack }, '⬇ 匯出 .bfpack'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void ctx.exportOfflinePackage('single-html') }, '⬇ 單檔離線 HTML（雙擊即玩）'),
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void ctx.exportOfflinePackage('portable-zip') }, '⬇ 可攜資料夾版 ZIP（含啟動器・大型專案推薦）'),
          h('button', { className: 'btn btn-sm', onClick: () => void ctx.exportOfflinePackage('offline-zip') }, '⬇ 靜態離線 ZIP（純 Runtime）'),
          h('button', { className: 'btn btn-sm', onClick: ctx.downloadPackJson }, '⬇ 下載純 JSON'),
          h('button', { className: 'btn btn-sm', onClick: () => fileInput.click() }, '⬆ 匯入 .bfpack / .json 檔'),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                let raw: unknown;
                try {
                  raw = JSON.parse(area.value);
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  ctx.jobs.record('匯入 JSON', 'err', msg);
                  ctx.studioToast(`JSON 格式錯誤：${msg}`);
                  return;
                }
                const parsed = parseDataPack(raw);
                if (!parsed.pack || parsed.errors.length > 0) {
                  ctx.jobs.record('匯入 JSON', 'err', parsed.errors.join('；'));
                  ctx.studioToast(`匯入失敗：${parsed.errors[0] ?? '資料包無效'}`);
                  return;
                }
                ctx.pack = parsed.pack;
                ctx.currentDomain = ctx.pack.rules.domain;
                ctx.domainSelect.value = ctx.currentDomain;
                ctx.persistPack();
                ctx.jobs.record('匯入 JSON', 'ok', `已套用 ${ctx.pack.rules.title}`);
                ctx.studioToast('已成功匯入並儲存資料包');
                ctx.renderCurrentRoute();
              },
            },
            '⬆ 套用下方 JSON',
          ),
          h(
            'button',
            {
              className: 'btn btn-sm',
              onClick: () => {
                if (!window.confirm('確定要還原目前領域的預設資料包嗎？（本機 DIY 編輯將被覆蓋）')) return;
                clearPackOverride(ctx.currentDomain);
                ctx.pack = cloneDataPack(getDataPack(ctx.currentDomain));
                ctx.jobs.record('還原預設資料', 'warn', `已還原 ${ctx.pack.rules.title}`);
                ctx.studioToast('已還原預設資料包');
                ctx.renderCurrentRoute();
              },
            },
            '還原預設資料包',
          ),
        ),
        area,
      ),
    );
  }
