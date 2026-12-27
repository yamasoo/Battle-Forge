import { describe, expect, it } from 'vitest';
import { FORK_NAME_MAX, validateForkName } from '../src/studio/forkDialog';
import { describePreflightProblems, formatBytes } from '../src/studio/packager';

describe('fork dialog name check', () => {
  it('rejects empty and over-long names, accepts normal ones', () => {
    expect(validateForkName('   ')).toMatch(/請輸入/);
    expect(validateForkName('x'.repeat(FORK_NAME_MAX + 1))).toMatch(/最多/);
    expect(validateForkName('甲午海戰（我的版本）')).toBeNull();
  });
});

describe('export preflight wording', () => {
  it('lists only the kinds of problems found', () => {
    const none = { estimatedBytes: 0, inlined: 3, missing: [], needsService: [], external: [], localOnlyStripped: 0 };
    expect(describePreflightProblems(none)).toEqual([]);
    const some = { ...none, missing: ['./assets/builtin/sprites/naval_xx.png'], external: ['https://a/b.mp3'] };
    const out = describePreflightProblems(some);
    expect(out).toHaveLength(2);
    expect(out[0]).toContain('naval_xx.png');
    expect(formatBytes(21 * 1024 * 1024)).toBe('21.0 MB');
  });
});
