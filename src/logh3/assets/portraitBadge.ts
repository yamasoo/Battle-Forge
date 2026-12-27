import { h } from '../../ui/dom';
import type { Logh3FactionId } from '../types';
import { portraitAssetPath } from './manifest';

/**
 * Render an admiral portrait badge that loads `/assets/logh3/portraits/admiral_XX.png`
 * directly with graceful fallback to faction default portrait or monogram text badge.
 */
export function createAdmiralPortraitBadge(
  admiralId: number,
  admiralName: string,
  faction: Logh3FactionId,
  palette: { metal: string; surfaceDark: string; selected: string },
  sizePx = 48,
): HTMLElement {
  const wrap = h('div', {
    style: `position:relative;width:${sizePx}px;height:${sizePx}px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${Math.max(12, Math.round(sizePx * 0.44))}px;border:2px solid ${palette.metal};background:${palette.surfaceDark};color:${palette.selected};flex-shrink:0;overflow:hidden;border-radius:3px;`,
    title: admiralName,
  });

  const fallbackSpan = h('span', {}, admiralName.slice(0, 1) || '將');
  wrap.appendChild(fallbackSpan);

  const img = h('img', {
    src: portraitAssetPath(admiralId),
    alt: admiralName,
    style: 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;',
  }) as HTMLImageElement;

  let triedDefault = false;
  img.addEventListener('load', () => {
    img.style.display = 'block';
    fallbackSpan.style.display = 'none';
  });
  img.addEventListener('error', () => {
    if (!triedDefault) {
      triedDefault = true;
      img.src =
        faction === 0
          ? '/assets/logh3/portraits/admiral_default_empire.png'
          : '/assets/logh3/portraits/admiral_default_alliance.png';
    } else {
      img.style.display = 'none';
      fallbackSpan.style.display = '';
    }
  });

  wrap.appendChild(img);
  return wrap;
}
