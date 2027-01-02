import type { HexTerrainSpec } from '@battle-forge/hexgrid';
import type { TacticSpec, UnitTypeSpec } from './types.ts';

/** Default field terrain. Every value can be overridden per pack. */
export const DEFAULT_TERRAINS: Record<string, HexTerrainSpec> = {
  plain: { id: 'plain', name: '平原', moveCost: { foot: 1, cavalry: 1, archer: 1 } },
  grass: { id: 'grass', name: '草原', moveCost: { foot: 1, cavalry: 1, archer: 1 }, burnable: true },
  forest: { id: 'forest', name: '森林', moveCost: { foot: 2, cavalry: 3, archer: 2 }, defenseBonus: 0.2, avoid: 10, blocksSight: true, burnable: true },
  mountain: { id: 'mountain', name: '山地', moveCost: { foot: 3, archer: 3 }, defenseBonus: 0.3, avoid: 15, blocksSight: true },
  river: { id: 'river', name: '河川', moveCost: {}, water: true },
  village: { id: 'village', name: '村莊', moveCost: { foot: 1, cavalry: 1, archer: 1 }, defenseBonus: 0.1, heal: 100 },
  wall: { id: 'wall', name: '城牆', moveCost: {}, blocksSight: false },
  gate: { id: 'gate', name: '城門', moveCost: { foot: 1, cavalry: 1, archer: 1 }, defenseBonus: 0.3 },
  town: { id: 'town', name: '城內', moveCost: { foot: 1, cavalry: 1, archer: 1 }, defenseBonus: 0.3 },
  castle: { id: 'castle', name: '本城', moveCost: { foot: 1, cavalry: 1, archer: 1 }, defenseBonus: 0.4 },
};

export const DEFAULT_UNIT_TYPES: Record<string, UnitTypeSpec> = {
  cavalry: {
    id: 'cavalry',
    name: '騎兵',
    move: 5,
    moveType: 'cavalry',
    minRange: 1,
    maxRange: 1,
    attack: 12,
    defense: 6,
    counters: { foot: 1.25, archer: 0.8 },
    tactics: ['rally'],
    siege: 0.5,
  },
  foot: {
    id: 'foot',
    name: '步兵',
    move: 4,
    moveType: 'foot',
    minRange: 1,
    maxRange: 1,
    attack: 8,
    defense: 10,
    counters: { archer: 1.25, cavalry: 0.8 },
    tactics: ['fire', 'rockfall', 'confuse', 'rally'],
    siege: 1.0,
  },
  archer: {
    id: 'archer',
    name: '弓兵',
    move: 3,
    moveType: 'archer',
    minRange: 2,
    maxRange: 2,
    attack: 9,
    defense: 5,
    counters: { cavalry: 1.25, foot: 0.8 },
    tactics: ['fire', 'confuse', 'rally'],
    siege: 0.3,
  },
};

export const DEFAULT_TACTICS: Record<string, TacticSpec> = {
  fire: { id: 'fire', name: '火計', kind: 'fire', cost: 12, range: 3, successBase: 60, power: 120, noRain: true },
  rockfall: { id: 'rockfall', name: '落石', kind: 'damage', cost: 10, range: 2, successBase: 70, power: 220, casterTerrain: ['mountain'] },
  confuse: { id: 'confuse', name: '混亂', kind: 'confuse', cost: 10, range: 3, successBase: 50, power: 2 },
  rally: { id: 'rally', name: '激勵', kind: 'morale', cost: 8, range: 2, successBase: 80, power: 20, friendly: true },
};
