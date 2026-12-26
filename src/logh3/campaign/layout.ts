import {
  LOGH3_CAPITAL_ALLIANCE,
  LOGH3_CAPITAL_EMPIRE,
  LOGH3_REGION_ISERLOHN,
  LOGH3_REGION_PHEZZAN,
} from './state';

/**
 * Clean-room normalized (0..1) galaxy coordinates for the 32 LOGH3 star regions:
 * - Empire (0..12) on the left/west
 * - Iserlohn Corridor (13) upper-center & Phezzan Corridor (14) lower-center
 * - Alliance (15..31) on the right/east
 */
export const LOGH3_REGION_COORDS: Record<number, { x: number; y: number }> = {
  0: { x: 0.06, y: 0.28 },
  1: { x: 0.12, y: 0.14 },
  2: { x: 0.16, y: 0.36 },
  3: { x: 0.10, y: 0.56 },
  4: { x: 0.14, y: 0.72 },
  5: { x: 0.22, y: 0.18 },
  6: { x: 0.24, y: 0.64 },
  7: { x: 0.27, y: 0.44 },
  8: { x: 0.33, y: 0.32 },
  9: { x: 0.31, y: 0.16 },
  10: { x: 0.37, y: 0.08 },
  11: { x: 0.40, y: 0.22 },
  12: { x: 0.43, y: 0.10 },
  13: { x: 0.50, y: 0.28 }, // 伊謝爾倫走廊
  14: { x: 0.48, y: 0.68 }, // 費沙走廊
  15: { x: 0.59, y: 0.40 },
  16: { x: 0.61, y: 0.20 },
  17: { x: 0.68, y: 0.12 },
  18: { x: 0.76, y: 0.16 },
  19: { x: 0.85, y: 0.26 },
  20: { x: 0.73, y: 0.32 },
  21: { x: 0.68, y: 0.46 },
  22: { x: 0.63, y: 0.60 },
  23: { x: 0.58, y: 0.78 },
  24: { x: 0.72, y: 0.82 },
  25: { x: 0.69, y: 0.68 },
  26: { x: 0.78, y: 0.58 },
  27: { x: 0.84, y: 0.44 },
  28: { x: 0.77, y: 0.72 },
  29: { x: 0.86, y: 0.78 },
  30: { x: 0.90, y: 0.60 },
  31: { x: 0.94, y: 0.42 }, // 巴拉特首都
};

export const LOGH3_SPECIAL_REGIONS: Record<number, 'capital' | 'fortress' | 'corridor'> = {
  [LOGH3_CAPITAL_EMPIRE]: 'capital',
  [LOGH3_CAPITAL_ALLIANCE]: 'capital',
  [LOGH3_REGION_ISERLOHN]: 'fortress',
  [LOGH3_REGION_PHEZZAN]: 'corridor',
};
