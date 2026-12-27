import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { buildDemoCampaignPack } from '../src/data/demoCampaign';
import { BattleSimulation } from '../src/engine/simulation';
import { cloneDataPack, parseDataPack } from '../src/engine/forgeStore';
import { resolveDomainLabel, resolveFactionLabel } from '../src/app/termPack';
import { BgmPlayer } from '../src/audio/bgm';
import {
  AI_WRITER_MAX_REPAIR_ROUNDS,
  computePackDiff,
  generateOfflineScenarioDraft,
  runAiDraftWithRepair,
} from '../src/studio/aiWriter';

describe('Stage E: 3-Chapter Campaign Demo, TermPack & BGM Player', () => {
  it('builds a valid 3-chapter space-opera demo campaign on land physics and simulates all chapters', () => {
    const demo = buildDemoCampaignPack();
    const { pack, errors } = parseDataPack(demo);
    expect(errors).toEqual([]);
    expect(pack).not.toBeNull();
    expect(pack!.campaigns?.[0].chapters.length).toBe(3);
    expect(pack!.presentation?.skin).toBe('space-opera');

    // TermPack overrides
    expect(resolveFactionLabel(pack!, 'blue')).toBe('自由同盟軍');
    expect(resolveFactionLabel(pack!, 'red')).toBe('銀河帝國軍');
    expect(resolveDomainLabel(pack!, 'land', '地面會戰')).toBe('星海會戰（密集陣列）');

    // Smoke-simulate all 3 campaign chapters in headless engine
    for (const ch of pack!.campaigns![0].chapters) {
      const scen = pack!.scenarios.find((s) => s.id === ch.scenarioId);
      expect(scen).toBeDefined();
      const sim = new BattleSimulation(pack!, scen!, ch.seed ?? 2026);
      for (let i = 0; i < 60; i++) sim.step(1 / 30);
      expect(sim.entities.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('falls back to default faction labels when no TermPack is active', () => {
    const plain = cloneDataPack(getDataPack('naval'));
    expect(resolveFactionLabel(plain, 'blue')).toBe('我方');
    expect(resolveFactionLabel(plain, 'red')).toBe('敵方');
  });

  it('resolves BGM URI from pack.presentation.bgm and degrades cleanly when unbound', () => {
    const pack = cloneDataPack(getDataPack('naval'));
    const player = new BgmPlayer();
    // Built-in packs ship with bundled BGM bound since v0.3.0.
    expect(player.resolveUri(pack, 'battle')).toMatch(/^\.\/assets\/builtin\/bgm\/.+\.mp3$/);
    const unbound = cloneDataPack(pack);
    unbound.presentation = { ...unbound.presentation, bgm: {}, scenarioBgm: {} };
    expect(player.resolveUri(unbound, 'battle')).toBeNull();

    pack.assets = { bgm_main: { id: 'bgm_main', kind: 'bgm', uri: '/audio/battle.mp3', source: 'as' } };
    pack.presentation = { bgm: { battle: 'bgm_main' } };
    expect(player.resolveUri(pack, 'battle')).toBe('/audio/battle.mp3');
    player.playForContext(pack, 'battle');
    expect(player.getCurrentContext()).toBe('battle');
    player.stop();
  });
});

describe('Stage E: AI Scenario Writer with 3-Round Repair & Diff', () => {
  it('generates valid offline scenario draft and computes structured Diff', () => {
    const base = cloneDataPack(getDataPack('naval'));
    const draft = generateOfflineScenarioDraft(base, {
      title: '海峽反擊戰',
      brief: '兩章連續艦隊遭遇戰',
      chapterCount: 2,
    });
    const validated = parseDataPack(draft);
    expect(validated.errors).toEqual([]);
    const diff = computePackDiff(base, validated.pack!);
    expect(diff.addedScenarios.length).toBe(2);
    expect(diff.addedCampaigns.length).toBe(1);
  });

  it('repairs invalid LLM output within 3 rounds and passes parseDataPack', async () => {
    const base = cloneDataPack(getDataPack('space'));
    const validTpl = Object.keys(base.templates)[0];
    let calls = 0;

    const result = await runAiDraftWithRepair(
      base,
      { title: '星域測試', brief: '測試修復迴圈', chapterCount: 1 },
      async (_prompt, prevErrors, round) => {
        calls++;
        if (round === 1) {
          // Intentionally invalid templateId
          return JSON.stringify({
            scenarios: [
              {
                id: 'ai_bad_1',
                name: '壞劇本',
                description: '測試',
                domain: 'space',
                terrain: [],
                units: [
                  { id: 'u1', name: '藍艦', faction: 'blue', templateId: 'nonexistent_tpl', divisionId: 'd1', divisionName: '藍隊', x: -5000, y: 0, angleDeg: 0 },
                  { id: 'u2', name: '紅艦', faction: 'red', templateId: validTpl, divisionId: 'd2', divisionName: '紅隊', x: 5000, y: 0, angleDeg: 180 },
                ],
              },
            ],
          });
        }
        expect(prevErrors.some((e) => e.includes('找不到單位模板'))).toBe(true);
        return JSON.stringify({
          scenarios: [
            {
              id: 'ai_fixed_1',
              name: '修復後劇本',
              description: '第二輪修正完成',
              domain: 'space',
              terrain: [],
              units: [
                { id: 'u1', name: '藍艦', faction: 'blue', templateId: validTpl, divisionId: 'd1', divisionName: '藍隊', x: -5000, y: 0, angleDeg: 0 },
                { id: 'u2', name: '紅艦', faction: 'red', templateId: validTpl, divisionId: 'd2', divisionName: '紅隊', x: 5000, y: 0, angleDeg: 180 },
              ],
            },
          ],
        });
      },
    );

    expect(calls).toBe(2);
    expect(result.ok).toBe(true);
    expect(result.rounds).toBe(2);
    expect(result.diff?.addedScenarios.length).toBe(1);
  });

  it('stops after max 3 repair rounds when LLM keeps returning invalid output', async () => {
    const base = cloneDataPack(getDataPack('naval'));
    const result = await runAiDraftWithRepair(
      base,
      { title: '失敗測試', brief: '永遠壞掉', chapterCount: 1 },
      async () => 'not valid json at all',
    );
    expect(result.ok).toBe(false);
    expect(result.rounds).toBe(AI_WRITER_MAX_REPAIR_ROUNDS);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
