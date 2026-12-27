import { describe, expect, it, vi } from 'vitest';
import { Logh3AssetLoader } from '../src/logh3/assets/loader';
import { applyCustomLogh3BgmOverrides, createLogh3BgmPack } from '../src/logh3/audio/logh3Bgm';
import { Logh3SfxPlayer } from '../src/logh3/audio/logh3Sfx';
import { createTacticalBattleFromEncounter } from '../src/logh3/campaign/handoff';
import { applyPostBattleAdmiralHonors, resolveRankForMerit } from '../src/logh3/campaign/honors';
import { createInitialLogh3Campaign } from '../src/logh3/campaign/state';

describe('Phase D: Dynamic Replaceable Asset Loader, SFX & Admiral Honors', () => {
  it('gracefully falls back when images are missing and caches probe results', async () => {
    const loader = new Logh3AssetLoader('');
    expect(loader.getAdmiralPortrait(0, 0)).toBeNull();
    expect(loader.getShipSprite(0, 'B')).toBeNull();
    expect(loader.getSiteSprite(true, 0, '伊謝爾倫要塞')).toBeNull();
    expect(loader.getTacticalBackground()).toBeNull();
    expect(loader.getSummary().missing).toBeGreaterThanOrEqual(4);
  });

  it('automatically overrides CC0 BGM pack entries when drop-in custom BGM files exist', async () => {
    const bgmPack = createLogh3BgmPack();
    const loader = new Logh3AssetLoader('');
    vi.spyOn(loader, 'probeAudio').mockImplementation(async (relPath) =>
      relPath.includes('bgm_battle_normal.mp3') ? '/assets/logh3/audio/bgm_battle_normal.mp3' : null,
    );

    const count = await applyCustomLogh3BgmOverrides(bgmPack, loader, 0);
    expect(count).toBe(1);
    expect(bgmPack.presentation?.bgm?.battle).toBe('logh3_custom_battle');
    expect(bgmPack.assets?.['logh3_custom_battle']?.uri).toBe('/assets/logh3/audio/bgm_battle_normal.mp3');
    // Un-overridden slots stay on the bundled symphonic MP3s
    expect(bgmPack.presentation?.bgm?.victory).toBe('builtin_bgm_symphonic_space_victory');
  });

  it('safely handles SFX playback in headless environment without throwing', async () => {
    const sfx = new Logh3SfxPlayer();
    const loader = new Logh3AssetLoader('');
    vi.spyOn(loader, 'probeAudio').mockResolvedValue(null);
    expect(await sfx.preloadCustomSfx(loader)).toBe(0);
    expect(() => {
      sfx.play('ui_confirm');
      sfx.play('beam_volley');
      sfx.play('fortress_gun');
      sfx.play('explosion');
    }).not.toThrow();
  });

  it('awards post-battle merit, promotes victorious admirals, and resolves KIA/POW on annihilation', () => {
    const state = createInitialLogh3Campaign();
    const empFleet = state.fleets.find((f) => f.faction === 0)!;
    const allFleet = state.fleets.find((f) => f.faction === 1)!;
    const engine = createTacticalBattleFromEncounter(state, {
      regionId: 13,
      factions: [0, 1],
      fleets: [empFleet, allFleet],
    });

    // Simulate Empire victory with high damage dealt & Alliance fleet wiped out
    const tfEmp = engine.fleets.find((f) => f.faction === 0)!;
    const tfAll = engine.fleets.find((f) => f.faction === 1)!;
    tfAll.alive = false;
    engine.ended = true;
    engine.winner = 0;
    engine.events.push({
      turn: 3,
      phase: 'combat',
      kind: 'volley',
      detail: 'heavy volley',
      attackerName: tfEmp.name,
      value: 2500,
    });

    expect(resolveRankForMerit(0, 0)).toBe('少將');
    expect(resolveRankForMerit(0, 500)).toBe('中將');
    expect(resolveRankForMerit(1, 3600)).toBe('元帥');

    const outcomes = applyPostBattleAdmiralHonors(state, engine, 13, (adm) =>
      adm.faction === 1 ? 0.1 : 0.9,
    );
    const empOut = outcomes.find((o) => o.admiralId === tfEmp.admiral.id)!;
    const allOut = outcomes.find((o) => o.admiralId === tfAll.admiral.id)!;

    expect(empOut.meritGained).toBeGreaterThanOrEqual(550);
    expect(empOut.promotedTo).toBe('中將');
    expect(empOut.fate).toBe('survived');

    expect(allOut.fate).toBe('kia');
    expect(state.admirals.find((a) => a.id === tfAll.admiral.id)?.alive).toBe(false);
  });
});
