import type {
  StrategicScenarioFleetSpec,
  StrategicScenarioSpec,
} from '../../strategy/scenario';
import type { Logh3Admiral, Logh3OwnerId, Logh3ScenarioSnapshot } from '../types';

/**
 * Clean-room novel-accurate LOGH3 strategic scenarios built on Battle-Forge's
 * reusable `StrategicScenarioSpec` schema (`src/strategy/scenario.ts`).
 *
 * When a user's local `pack.json` provides parsed `FLEET.DT*`/`SHIP.DT*`
 * fleets, those exact historical deployments take priority; otherwise (and for
 * S1 opening or Studio-authored scenarios) these novel-based presets provide
 * rich multi-fleet starting positions immediately out of the box.
 */
export const LOGH3_NOVEL_SCENARIOS: readonly StrategicScenarioSpec[] = [
  {
    id: 's1_796',
    name: 'S1 銀河黎明（796/01）',
    summary: '亞斯提會戰前夕，帝國與同盟各自於首都星域集結主力艦隊。',
    year: 796,
    month: 1,
    turn: 0,
    treasury: [45592, 45592],
    fleets: [
      {
        id: 'emp_s1_main',
        name: '帝國遠征主力艦隊',
        faction: 0,
        admiralId: 0,
        adjutantId: 1,
        regionId: 0, // 瓦爾哈拉
        destinationRegionId: null,
        formationIndex: 1, // 紡錘
        morale: 100,
        shipsByKind: [15000, 6000, 12000, 2000, 6000, 3000, 1000],
      },
      {
        id: 'emp_s1_van',
        name: '帝國疾風機動艦隊',
        faction: 0,
        admiralId: 2,
        adjutantId: null,
        regionId: 7, // 亞爾維斯前線
        destinationRegionId: null,
        formationIndex: 4, // Ｍ字
        morale: 100,
        shipsByKind: [9000, 6000, 8000, 0, 6000, 3000, 0],
      },
      {
        id: 'all_s1_main',
        name: '同盟第１３艦隊',
        faction: 1,
        admiralId: 52,
        adjutantId: null,
        regionId: 31, // 巴拉特
        destinationRegionId: null,
        formationIndex: 2, // 半月
        morale: 100,
        shipsByKind: [12000, 6000, 12000, 2000, 6000, 3000, 1000],
      },
      {
        id: 'all_s1_guard',
        name: '同盟第５艦隊',
        faction: 1,
        admiralId: 44,
        adjutantId: null,
        regionId: 25, // 干達巴爾
        destinationRegionId: null,
        formationIndex: 1, // 紡錘
        morale: 100,
        shipsByKind: [12000, 3000, 8000, 2000, 6000, 3000, 0],
      },
    ],
  },
  {
    id: 'dt8',
    name: '亞姆力札會戰（796/10）',
    summary: '同盟大舉遠征帝國領遭焦土斷糧，帝國雙翼反擊包圍亞姆力札星域。',
    year: 796,
    month: 10,
    turn: 9,
    treasury: [52000, 38000],
    fleets: [
      {
        id: 'emp_dt8_0',
        name: '帝國元帥本隊',
        faction: 0,
        admiralId: 0,
        adjutantId: null,
        regionId: 7, // 亞爾維斯 -> 亞姆力札
        destinationRegionId: 8,
        formationIndex: 4,
        morale: 100,
        shipsByKind: [15000, 6000, 12000, 2000, 3000, 3000, 1000],
      },
      {
        id: 'emp_dt8_1',
        name: '帝國別動包抄艦隊',
        faction: 0,
        admiralId: 1,
        adjutantId: null,
        regionId: 11, // 優茲黑姆 -> 伊謝爾倫
        destinationRegionId: 13,
        formationIndex: 4,
        morale: 100,
        shipsByKind: [9000, 9000, 8000, 0, 3000, 3000, 0],
      },
      {
        id: 'emp_dt8_2',
        name: '帝國雙璧前鋒艦隊',
        faction: 0,
        admiralId: 2,
        adjutantId: 3,
        regionId: 9, // 亞凡海爾 -> 亞姆力札
        destinationRegionId: 8,
        formationIndex: 1,
        morale: 100,
        shipsByKind: [12000, 6000, 8000, 0, 6000, 3000, 0],
      },
      {
        id: 'all_dt8_13',
        name: '同盟第１３艦隊（亞姆力札殿軍）',
        faction: 1,
        admiralId: 52,
        adjutantId: null,
        regionId: 8, // 亞姆力札
        destinationRegionId: null,
        formationIndex: 1,
        morale: 100,
        shipsByKind: [12000, 3000, 8000, 2000, 3000, 3000, 1000],
      },
      {
        id: 'all_dt8_5',
        name: '同盟第５艦隊（亞姆力札守軍）',
        faction: 1,
        admiralId: 44,
        adjutantId: null,
        regionId: 8, // 亞姆力札
        destinationRegionId: null,
        formationIndex: 2,
        morale: 95,
        shipsByKind: [12000, 3000, 8000, 0, 6000, 3000, 0],
      },
      {
        id: 'all_dt8_iserlohn',
        name: '伊謝爾倫駐留艦隊',
        faction: 1,
        admiralId: 40,
        adjutantId: null,
        regionId: 13, // 伊謝爾倫
        destinationRegionId: null,
        formationIndex: 5,
        morale: 90,
        shipsByKind: [9000, 0, 8000, 2000, 3000, 3000, 1000],
      },
    ],
  },
  {
    id: 'dt9',
    name: '諸神的黃昏（798/11）',
    summary: '帝國軍雙路並進：主力奇襲費沙迴廊，牽制軍猛攻伊謝爾倫要塞。',
    year: 798,
    month: 11,
    turn: 34,
    treasury: [68000, 42000],
    fleets: [
      {
        id: 'emp_dt9_0',
        name: '帝國本營（費沙進攻軍）',
        faction: 0,
        admiralId: 0,
        adjutantId: null,
        regionId: 2, // 亞爾提那 -> 費沙
        destinationRegionId: 14,
        formationIndex: 4,
        morale: 100,
        shipsByKind: [15000, 6000, 12000, 2000, 3000, 3000, 1000],
      },
      {
        id: 'emp_dt9_2',
        name: '疾風之狼先遣隊',
        faction: 0,
        admiralId: 2,
        adjutantId: null,
        regionId: 7, // 亞爾維斯 -> 費沙
        destinationRegionId: 14,
        formationIndex: 1,
        morale: 100,
        shipsByKind: [12000, 9000, 8000, 0, 3000, 3000, 0],
      },
      {
        id: 'emp_dt9_3',
        name: '伊謝爾倫牽制軍',
        faction: 0,
        admiralId: 3,
        adjutantId: null,
        regionId: 8, // 亞姆力札 -> 伊謝爾倫
        destinationRegionId: 13,
        formationIndex: 4,
        morale: 100,
        shipsByKind: [12000, 6000, 12000, 2000, 3000, 3000, 0],
      },
      {
        id: 'all_dt9_yang',
        name: '伊謝爾倫駐留主力艦隊',
        faction: 1,
        admiralId: 52,
        adjutantId: null,
        regionId: 13, // 伊謝爾倫
        destinationRegionId: null,
        formationIndex: 2,
        morale: 100,
        shipsByKind: [12000, 3000, 8000, 2000, 6000, 3000, 1000],
      },
      {
        id: 'all_dt9_bucock',
        name: '同盟本土防衛艦隊',
        faction: 1,
        admiralId: 44,
        adjutantId: null,
        regionId: 31, // 巴拉特
        destinationRegionId: null,
        formationIndex: 5,
        morale: 100,
        shipsByKind: [15000, 3000, 12000, 2000, 3000, 3000, 1000],
      },
    ],
  },
  {
    id: 'dta',
    name: '巴米利恩會戰（799/03）',
    summary: '帝國突破費沙直逼同盟本土，雙方最高統帥於巴米利恩星域決戰。',
    year: 799,
    month: 3,
    turn: 38,
    treasury: [74000, 34000],
    fleets: [
      {
        id: 'emp_dta_0',
        name: '帝國大本營主力',
        faction: 0,
        admiralId: 0,
        adjutantId: null,
        regionId: 25, // 干達巴爾
        destinationRegionId: null,
        formationIndex: 4,
        morale: 100,
        shipsByKind: [15000, 6000, 12000, 2000, 3000, 3000, 1000],
      },
      {
        id: 'emp_dta_2',
        name: '帝國右翼機動軍',
        faction: 0,
        admiralId: 2,
        adjutantId: null,
        regionId: 25, // 干達巴爾
        destinationRegionId: null,
        formationIndex: 1,
        morale: 100,
        shipsByKind: [12000, 6000, 12000, 0, 3000, 3000, 0],
      },
      {
        id: 'emp_dta_12',
        name: '巴米利恩前鋒艦隊',
        faction: 0,
        admiralId: 12,
        adjutantId: null,
        regionId: 28, // 巴米利恩
        destinationRegionId: 26,
        formationIndex: 1,
        morale: 95,
        shipsByKind: [12000, 3000, 8000, 0, 3000, 3000, 0],
      },
      {
        id: 'all_dta_yang',
        name: '楊艦隊本隊（萊加爾集結）',
        faction: 1,
        admiralId: 52,
        adjutantId: null,
        regionId: 27, // 萊加爾 -> 巴米利恩前線
        destinationRegionId: 26,
        formationIndex: 2,
        morale: 100,
        shipsByKind: [12000, 3000, 12000, 2000, 6000, 3000, 1000],
      },
      {
        id: 'all_dta_att',
        name: '同盟機動分艦隊',
        faction: 1,
        admiralId: 40,
        adjutantId: null,
        regionId: 27, // 萊加爾 -> 巴米利恩前線
        destinationRegionId: 26,
        formationIndex: 1,
        morale: 100,
        shipsByKind: [9000, 3000, 8000, 2000, 3000, 3000, 0],
      },
    ],
  },
];

export function getNovelScenarioPreset(scenarioId: string): StrategicScenarioSpec {
  return (
    LOGH3_NOVEL_SCENARIOS.find((s) => s.id === scenarioId) ?? LOGH3_NOVEL_SCENARIOS[0]
  );
}

/**
 * Resolve initial fleet deployments for a scenario:
 * 1) Prefer exact imported `FLEET.DT* / SHIP.DT*` deployments when present.
 * 2) Otherwise fall back to the novel-accurate `StrategicScenarioSpec` preset,
 *    safely remapping admiral IDs to available living admirals in clean-room mode.
 */
export function resolveScenarioInitialFleets(
  scenarioId: string,
  admirals: readonly Logh3Admiral[],
  scenarioSnap?: Logh3ScenarioSnapshot,
): StrategicScenarioFleetSpec[] {
  const sourceFleets =
    scenarioSnap?.fleets && scenarioSnap.fleets.length > 0
      ? scenarioSnap.fleets
      : getNovelScenarioPreset(scenarioId).fleets;

  const usedAdmirals = new Set<number>();
  const pickAdmiral = (preferredId: number, faction: 0 | 1): number => {
    const exact = admirals.find(
      (a) => a.id === preferredId && a.alive && a.faction === faction && !usedAdmirals.has(a.id),
    );
    if (exact) {
      usedAdmirals.add(exact.id);
      return exact.id;
    }
    const fallback = admirals.find(
      (a) => a.alive && a.faction === faction && !usedAdmirals.has(a.id),
    );
    if (fallback) {
      usedAdmirals.add(fallback.id);
      return fallback.id;
    }
    return preferredId;
  };

  return sourceFleets.map((fl) => {
    const faction: 0 | 1 = fl.faction === 1 ? 1 : 0;
    const admiralId = pickAdmiral(fl.admiralId, faction);
    let adjutantId: number | null = null;
    if (fl.adjutantId !== null) {
      const adj = admirals.find(
        (a) =>
          a.id === fl.adjutantId &&
          a.alive &&
          a.faction === fl.faction &&
          !usedAdmirals.has(a.id),
      );
      if (adj) {
        usedAdmirals.add(adj.id);
        adjutantId = adj.id;
      }
    }
    return {
      ...fl,
      admiralId,
      adjutantId,
      shipsByKind: [...fl.shipsByKind],
    };
  });
}

/** Optional clean-room region owner hints for historical scenarios when no local pack is loaded. */
export function resolveCleanRoomRegionOwners(scenarioId: string): Logh3OwnerId[] | null {
  if (scenarioId === 'dt8') {
    // Alliance holds Iserlohn (13) & pushed into Amritsar (8)
    return Array.from({ length: 32 }, (_, i) =>
      i === 13 || i === 8 ? 1 : i <= 9 ? 0 : i >= 19 ? 1 : 2,
    ) as Logh3OwnerId[];
  }
  if (scenarioId === 'dt9') {
    // Empire holds 0..12, Alliance holds 13 (Iserlohn) & 15..31, Phezzan (14) neutral
    return Array.from({ length: 32 }, (_, i) =>
      i === 14 ? 2 : i <= 12 ? 0 : 1,
    ) as Logh3OwnerId[];
  }
  if (scenarioId === 'dta') {
    // Empire conquered Iserlohn (13), Phezzan (14), and pushed to Gandharva (25) / Vermilion (28)
    return Array.from({ length: 32 }, (_, i) =>
      i <= 25 || i === 28 ? 0 : 1,
    ) as Logh3OwnerId[];
  }
  return null;
}
