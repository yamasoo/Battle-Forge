export interface IndicatorViewport {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
}

export interface IndicatorPoint {
  x: number;
  y: number;
}

export interface IndicatorSafeArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export type IndicatorTextAlign = 'left' | 'center' | 'right';

export interface IndicatorLayout {
  ex: number;
  ey: number;
  labelX: number;
  labelY: number;
  align: IndicatorTextAlign;
  angle: number;
}

export const INDICATOR_RESERVES = {
  left: 56,
  // Right safe edge also stays clear of the bottom-right minimap
  // (12 margin + 160 minimap + 12 gap = 184) and the 76px camera column.
  right: 184,
  top: 72,
  topGap: 16,
  bottom: 120,
  bottomGap: 24,
  edgeMargin: 24,
  labelOffsetY: 16,
  alignReach: 120,
} as const;

/** Safe rectangle the indicator arrow and its label must stay inside. */
export function indicatorSafeArea(viewport: IndicatorViewport): IndicatorSafeArea {
  const padTop = Math.max(INDICATOR_RESERVES.top, viewport.insetTop + INDICATOR_RESERVES.topGap);
  const padBottom = Math.max(INDICATOR_RESERVES.bottom, viewport.insetBottom + INDICATOR_RESERVES.bottomGap);
  const right = Math.max(INDICATOR_RESERVES.left, viewport.width - INDICATOR_RESERVES.right);
  const bottom = Math.max(padTop, viewport.height - padBottom);
  return { left: INDICATOR_RESERVES.left, right, top: padTop, bottom };
}

/** True when the point lies inside the clear viewport, inset by the edge margin. */
export function isInsideClearViewport(point: IndicatorPoint, viewport: IndicatorViewport): boolean {
  const margin = INDICATOR_RESERVES.edgeMargin;
  return (
    point.x >= margin &&
    point.x <= viewport.width - margin &&
    point.y >= viewport.insetTop + margin &&
    point.y <= viewport.height - viewport.insetBottom - margin
  );
}

/** Clamp an offscreen enemy position into the safe area and choose label alignment. Returns null when onscreen. */
export function layoutIndicator(point: IndicatorPoint, viewport: IndicatorViewport): IndicatorLayout | null {
  if (isInsideClearViewport(point, viewport)) return null;

  const area = indicatorSafeArea(viewport);
  const ex = Math.min(area.right, Math.max(area.left, point.x));
  const ey = Math.min(area.bottom, Math.max(area.top, point.y));

  let align: IndicatorTextAlign = 'center';
  if (ex >= area.right - INDICATOR_RESERVES.alignReach) align = 'right';
  else if (ex <= area.left + INDICATOR_RESERVES.alignReach) align = 'left';

  const labelY = Math.min(ey + INDICATOR_RESERVES.labelOffsetY, area.bottom);
  const angle = Math.atan2(point.y - viewport.height * 0.5, point.x - viewport.width * 0.5);
  return { ex, ey, labelX: ex, labelY, align, angle };
}
