import { describe, expect, it } from 'vitest';
import { bgmRequest, portraitPrompt, spritePrompt } from '../src/shared/assetPanel.ts';

describe('素材 prompts', () => {
  it('portrait prompts carry the name, role, archetype and style', () => {
    const p = portraitPrompt({ id: 'zhuge', name: '諸葛亮', role: '軍師', stats: { lead: 90, war: 38, int: 100 } }, 'late Eastern Han dynasty China');
    expect(p.prompt).toContain('諸葛亮');
    expect(p.prompt).toContain('軍師');
    expect(p.prompt).toContain('strategist');
    expect(p.prompt).toContain('late Eastern Han');
    expect(p.negative).toContain('text');
    expect(portraitPrompt({ id: 'z', name: '張飛', stats: { lead: 80, war: 98, int: 30 } }, 'x').prompt).toContain('general');
  });

  it('sprite prompts ask for a flat green screen', () => {
    const p = spritePrompt({ id: 'light_cav', name: '輕騎兵', kind: 'cavalry' }, 'Sengoku Japan');
    expect(p.prompt).toContain('#00FF00');
    expect(p.prompt).toContain('cavalry');
    expect(p.prompt).toContain('Sengoku');
  });

  it('music requests differ by scene and save to the shared library', () => {
    const a = bgmRequest('battle', 'shamisen, taiko', '信長');
    const b = bgmRequest('defeat', 'shamisen, taiko', '信長');
    expect(a.tags).toContain('shamisen');
    expect(a.bpm).toBeGreaterThan(b.bpm);
    expect(b.duration).toBeLessThan(a.duration);
    expect(a.saveToShared).toBe(true);
    expect(a.sharedLabel).toContain('信長');
  });
});
