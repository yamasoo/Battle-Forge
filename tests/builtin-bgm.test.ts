import { describe, expect, it } from 'vitest';
import { getDataPack } from '../src/data';
import { cloneDataPack } from '../src/engine/forgeStore';
import { bindBuiltinBgm, buildBuiltinBgmAssets, extractAudioPack, BUILTIN_BGM_PROFILE_LABELS } from '../src/audio/builtinBgm';
import { createLogh3BgmPack } from '../src/logh3/audio/logh3Bgm';
import { listStudioProjects, loadProjectPack, migrateLegacyBuiltInSaves } from '../src/studio/projectStore';

class Mem implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const BUILTINS = [
  ['builtin_naval', 'naval_march'],
  ['builtin_land', 'napoleonic_fife'],
  ['builtin_space', 'scifi_ambient'],
  ['builtin_logh_alliance', 'symphonic_space'],
  ['builtin_strategic_three_kingdoms', 'eastern_war'],
  ['builtin_strategic_logh3', 'symphonic_space'],
] as const;

describe('bundled BGM', () => {
  it('every style has its 6 MP3 files on disk', async () => {
    // Loaded dynamically: the project has no Node type declarations for tsc.
    const { existsSync } = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { existsSync: (p: string) => boolean };
    for (const profile of Object.keys(BUILTIN_BGM_PROFILE_LABELS)) {
      const { assets } = buildBuiltinBgmAssets(profile as never);
      for (const a of Object.values(assets)) expect(existsSync(`public/${a.uri.slice(2)}`), a.uri).toBe(true);
    }
  });

  it.each(BUILTINS)('%s binds all 6 slots to its own bundled MP3s', (id, profile) => {
    const pack = loadProjectPack(id, new Mem());
    for (const slot of ['menu', 'deploy', 'battle', 'climax', 'victory', 'defeat']) {
      const asset = pack.assets?.[pack.presentation?.bgm?.[slot as 'menu'] ?? ''];
      expect(asset?.uri, `${id} ${slot}`).toBe(`./assets/builtin/bgm/${profile}_${slot}.mp3`);
    }
  });

  it('switching style rebinds bundled slots but keeps the user’s own tracks', () => {
    const pack = cloneDataPack(getDataPack('naval'));
    pack.assets!.mine = { id: 'mine', kind: 'bgm', uri: 'data:audio/mpeg;base64,AA==', source: 'inline' };
    pack.presentation!.bgm!.battle = 'mine';
    const changed = bindBuiltinBgm(pack, 'eastern_war');
    expect(changed).toBe(5);
    expect(pack.presentation?.bgm?.battle).toBe('mine');
    expect(pack.assets?.[pack.presentation!.bgm!.menu!]?.uri).toBe('./assets/builtin/bgm/eastern_war_menu.mp3');
  });

  it('extractAudioPack carries only the project music onto another pack', () => {
    const tk = loadProjectPack('builtin_strategic_three_kingdoms', new Mem());
    const audio = extractAudioPack(cloneDataPack(getDataPack('land')), tk);
    expect(audio.presentation?.bgmProfile).toBe('eastern_war');
    expect(audio.assets?.[audio.presentation!.bgm!.battle!]?.uri).toBe('./assets/builtin/bgm/eastern_war_battle.mp3');
    expect(audio.templates).toEqual(getDataPack('land').templates); // battles still use the land pack
  });

  it('LOGH3 default music is the bundled symphonic set (not git-ignored local CC0 files)', () => {
    const p = createLogh3BgmPack();
    for (const id of Object.values(p.presentation!.bgm!)) expect(p.assets![id!].uri).toMatch(/^\.\/assets\/builtin\/bgm\/symphonic_space_/);
  });
});

describe('legacy saved copies of built-in templates', () => {
  it('are moved into their own project and no longer hide the template', () => {
    const store = new Mem();
    const old = cloneDataPack(getDataPack('naval'));
    delete old.presentation!.bgm; // what a pre-0.3.0 save looked like
    old.rules.subtitle = '我以前改過的版本';
    store.setItem('bf.studio.projects.pack.v1.builtin_naval', JSON.stringify(old));

    const created = migrateLegacyBuiltInSaves(store);
    expect(created).toHaveLength(1);
    expect(created[0]).toContain('舊版存檔');
    expect(store.getItem('bf.studio.projects.pack.v1.builtin_naval')).toBeNull();

    const template = loadProjectPack('builtin_naval', store);
    expect(template.presentation?.bgm?.battle).toBe('builtin_bgm_naval_march_battle');
    const copy = listStudioProjects(store).find((p) => p.name.includes('舊版存檔'))!;
    expect(loadProjectPack(copy.id, store).rules.subtitle).toBe('我以前改過的版本');
  });

  it('an unchanged saved copy is just removed', () => {
    const store = new Mem();
    store.setItem('bf.studio.projects.pack.v1.builtin_space', JSON.stringify(loadProjectPack('builtin_space', new Mem())));
    expect(migrateLegacyBuiltInSaves(store)).toEqual([]);
    expect(store.getItem('bf.studio.projects.pack.v1.builtin_space')).toBeNull();
  });
});
