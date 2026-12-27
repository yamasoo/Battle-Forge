/**
 * Studio page: 跨站資料庫（NS / VN / AS）.
 * Moved out of studio/main.ts; shared Studio state is reached through `ctx`.
 */
import { clearChildren, h } from '../../ui/dom';
import { AsSongBrief, BGM_SLOT_LABELS, BgmSlot, NsBookBrief, SuiteStatusResponse, VnBookBrief, VnLibraryBrief, bindAsSongToPack, fetchAsSongs, fetchNsBooks, fetchSuiteStatus, fetchVnBooks, registerNsBookTermPack, registerVnAssetRef } from '../integrations';
import type { StudioPageContext } from './context';

// Page-local state, kept across re-renders.
let suiteStatusCache: SuiteStatusResponse | null = null;
let nsBooksCache: NsBookBrief[] = [];
let vnBooksCache: VnBookBrief[] = [];
let vnLibraryCache: VnLibraryBrief[] = [];
let asSongsCache: AsSongBrief[] = [];
let selectedBgmSlot: BgmSlot = 'battle';

export function renderCatalog(ctx: StudioPageContext): void {
    const statusBox = h('div', { className: 'kv-grid' });
    const nsBox = h('div', null);
    const vnBox = h('div', null);
    const asBox = h('div', null);

    const paintStatus = () => {
      clearChildren(statusBox);
      const defs: Array<{ key: 'portal' | 'ns' | 'vn' | 'as' | 'cs'; label: string; url: string }> = [
        { key: 'portal', label: 'TX Portal', url: ctx.endpoints.portalUrl },
        { key: 'ns', label: 'Novel Studio', url: ctx.endpoints.nsUrl },
        { key: 'vn', label: 'T2VN', url: ctx.endpoints.vnUrl },
        { key: 'as', label: 'Audio Studio', url: ctx.endpoints.asUrl },
        { key: 'cs', label: 'Chat Studio', url: ctx.endpoints.csUrl },
      ];
      for (const d of defs) {
        const st = suiteStatusCache?.services?.[d.key];
        const stateText = st
          ? st.online
            ? `● 在線${st.count > 0 ? `（${st.count} 項）` : ''}`
            : '○ 離線（已優雅降級）'
          : '尚未偵測';
        statusBox.appendChild(
          h(
            'div',
            { className: 'kv' },
            h('span', { className: 'kv-label' }, d.label),
            h('span', { className: 'kv-val' }, stateText),
            h('a', { href: d.url, target: '_blank', rel: 'noopener', style: { fontSize: '12px' } }, d.url),
          ),
        );
      }
    };

    const paintNs = () => {
      clearChildren(nsBox);
      if (nsBooksCache.length === 0) {
        nsBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 Novel Studio 書目（服務離線或書庫為空，不影響本機專案運作）。'),
        );
        return;
      }
      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const b of nsBooksCache) {
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, b.name),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `章節 ${b.chaptersWritten}/${b.chaptersPlanned} · ${b.chars.toLocaleString()} 字 · ${b.lang}`,
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '6px' } },
              h(
                'a',
                {
                  className: 'btn btn-ghost btn-sm',
                  href: `${ctx.endpoints.nsUrl}/#/b/${encodeURIComponent(b.id)}`,
                  target: '_blank',
                  rel: 'noopener',
                },
                '開啟 NS ↗',
              ),
              h(
                'button',
                {
                  className: 'btn btn-sm',
                  onClick: () => {
                    const tpId = registerNsBookTermPack(ctx.pack, b.id, b.name);
                    ctx.persistPack();
                    ctx.jobs.record('NS 名詞包參考', 'ok', `已建立 ${tpId} 並設為作用中名詞包`);
                    ctx.studioToast(`已建立名詞包參考：${b.name}`);
                    ctx.renderCurrentRoute();
                  },
                },
                '建立名詞包參考',
              ),
            ),
          ),
        );
      }
      nsBox.appendChild(list);
    };

    const paintVn = () => {
      clearChildren(vnBox);
      if (vnBooksCache.length === 0 && vnLibraryCache.length === 0) {
        vnBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 T2VN 作品或視覺卡資料（服務離線時自動降級）。'),
        );
        return;
      }
      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const b of vnBooksCache) {
        const lib = vnLibraryCache.find((l) => l.dirName === b.sourceDir);
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, b.displayName),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `章節 ${b.chapters} · 已校對 ${b.reviewed}${lib ? ` · 視覺卡 ${lib.visualCards} 張` : ''}`,
              ),
            ),
            h(
              'button',
              {
                className: 'btn btn-sm',
                onClick: () => {
                  const ref = registerVnAssetRef(ctx.pack, b.bookId, b.displayName);
                  ctx.persistPack();
                  ctx.jobs.record('登記 VN 素材參考', 'ok', `已加入資產 ${ref.id}`);
                  ctx.studioToast(`已登記 VN 素材：${b.displayName}`);
                  ctx.renderCurrentRoute();
                },
              },
              '登記為資產參考',
            ),
          ),
        );
      }
      vnBox.appendChild(list);
    };

    const paintAs = () => {
      clearChildren(asBox);
      const currentBgm = ctx.pack.presentation?.bgm ?? {};
      const bgmSummary = h(
        'div',
        { className: 'kv-grid', style: { marginBottom: '12px' } },
        ...(['deploy', 'battle', 'climax', 'victory', 'defeat'] as BgmSlot[]).map((slot) => {
          const aid = currentBgm[slot];
          const label = aid ? (ctx.pack.assets?.[aid]?.label ?? aid) : '（未綁定）';
          return h(
            'div',
            { className: 'kv' },
            h('span', { className: 'kv-label' }, BGM_SLOT_LABELS[slot]),
            h('span', { className: 'kv-val' }, label),
          );
        }),
      );
      asBox.appendChild(bgmSummary);

      if (asSongsCache.length === 0) {
        asBox.appendChild(
          h('p', { className: 'page-sub' }, '目前無 Audio Studio 曲目（請確認 AS :8030 已啟動並點擊「同步全部資料庫」）。'),
        );
        return;
      }

      const slotSelect = h(
        'select',
        {
          className: 'select',
          style: { maxWidth: '220px', marginBottom: '10px' },
          onChange: (e: Event) => {
            selectedBgmSlot = (e.target as HTMLSelectElement).value as BgmSlot;
          },
        },
        ...(['deploy', 'battle', 'climax', 'victory', 'defeat', 'menu'] as BgmSlot[]).map((slot) =>
          h('option', { value: slot, selected: slot === selectedBgmSlot }, `綁定情境：${BGM_SLOT_LABELS[slot]}`),
        ),
      ) as HTMLSelectElement;
      slotSelect.value = selectedBgmSlot;
      asBox.appendChild(slotSelect);

      const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
      for (const song of asSongsCache) {
        list.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                border: '1px solid var(--line)',
                borderRadius: '8px',
              },
            },
            h(
              'div',
              null,
              h('strong', null, song.title),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--fg-muted)' } },
                `${song.duration > 0 ? `${Math.round(song.duration)}s` : '長度未知'}${song.tags.length ? ` · ${song.tags.join(', ')}` : ''}`,
              ),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              song.proxyAudioUrl
                ? h('audio', { controls: true, preload: 'none', src: song.proxyAudioUrl, style: { height: '32px' } })
                : null,
              h(
                'button',
                {
                  className: 'btn btn-primary btn-sm',
                  onClick: () => {
                    const ref = bindAsSongToPack(ctx.pack, song, selectedBgmSlot);
                    ctx.persistPack();
                    ctx.jobs.record('綁定劇本 BGM', 'ok', `${BGM_SLOT_LABELS[selectedBgmSlot]} → ${ref.label}`);
                    ctx.studioToast(`已綁定「${song.title}」至${BGM_SLOT_LABELS[selectedBgmSlot]}`);
                    paintAs();
                  },
                },
                '綁定至目前情境',
              ),
            ),
          ),
        );
      }
      asBox.appendChild(list);
    };

    const syncAll = async () => {
      ctx.studioToast('正在偵測 TX Suite 服務並同步資料庫…');
      const [st, ns, vn, as] = await Promise.all([
        fetchSuiteStatus(ctx.endpoints),
        fetchNsBooks(ctx.endpoints.nsUrl),
        fetchVnBooks(ctx.endpoints.vnUrl),
        fetchAsSongs(ctx.endpoints.asUrl),
      ]);
      suiteStatusCache = st;
      nsBooksCache = ns.books;
      vnBooksCache = vn.books;
      vnLibraryCache = vn.library;
      asSongsCache = as.songs;
      paintStatus();
      paintNs();
      paintVn();
      paintAs();
      const onlineCount = st
        ? Object.values(st.services).filter((s) => s.online).length
        : 0;
      ctx.jobs.record(
        '跨站資料庫同步',
        onlineCount > 0 ? 'ok' : 'warn',
        `在線服務 ${onlineCount}/5 · NS ${ns.books.length} 書 · VN ${vn.books.length} 作 · AS ${as.songs.length} 曲`,
      );
      ctx.studioToast(`同步完成：${onlineCount}/5 個服務在線`);
    };

    paintStatus();
    paintNs();
    paintVn();
    paintAs();

    ctx.shell.viewEl.append(
      h(
        'div',
        { className: 'page-head' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, '跨站資料庫（TX Suite：NS／VN／AS）'),
          h('p', { className: 'page-sub' }, '唯讀檢索 Novel Studio 書庫、T2VN 素材與 Audio Studio 曲庫，離線時自動降級不影響本機資料包。'),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          h('button', { className: 'btn btn-primary btn-sm', onClick: () => void syncAll() }, '↻ 偵測並同步全部資料庫'),
          h('a', { className: 'btn btn-sm', href: ctx.endpoints.portalUrl, target: '_blank', rel: 'noopener' }, '開啟 TX Portal ↗'),
        ),
      ),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'TX Suite 本機服務狀態'), statusBox),
      h(
        'div',
        { className: 'card' },
        h('div', { className: 'card-title' }, '單獨使用 Battle-Forge？選配 t2x-suite 生態系指南'),
        h(
          'p',
          { className: 'page-sub', style: { marginBottom: '8px' } },
          'Battle-Forge 可 100% 獨立運行（所有戰術模擬、DIY 編輯、AI 草稿與離線打包均不依賴外部服務）。若你希望打造完整的長篇戰役宇宙，搭配安裝本機套件 t2x-suite 可一次解鎖：',
        ),
        h(
          'div',
          { className: 'kv-grid' },
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Novel Studio (:8765)'), h('span', { className: 'kv-val' }, '匯入小說世界觀與名詞包')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'T2VN (:7866)'), h('span', { className: 'kv-val' }, '複用角色立繪與視覺卡')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Audio Studio (:8030)'), h('span', { className: 'kv-val' }, '試聽並綁定原創戰場 OST')),
          h('div', { className: 'kv' }, h('span', { className: 'kv-label' }, 'Chat Studio (:8020)'), h('span', { className: 'kv-val' }, '本機 GGUF 驅動 AI 編劇')),
        ),
        h(
          'p',
          { className: 'page-sub', style: { marginTop: '8px' } },
          '已安裝 t2x-suite 時，直接執行 t2x-suite 的 start.bat 即可一併自動拉起全部服務與 Battle-Forge Studio (:8780)；未安裝時亦可安心以單機模式繼續創作。',
        ),
      ),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'Audio Studio 曲庫試聽與情境 BGM 綁定'), asBox),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'Novel Studio 書庫與名詞包參考（唯讀）'), nsBox),
      h('div', { className: 'card' }, h('div', { className: 'card-title' }, 'T2VN 作品與視覺卡素材參考（唯讀）'), vnBox),
    );
  }
