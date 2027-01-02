import schema from '../schema/command.schema.json';
import { describe, expect, it } from 'vitest';
import type { Command } from '../src/index.ts';

describe('turnkit JSON Schema stays in sync', () => {
  it('covers every Command kind with matching fields', () => {
    const samples: Command[] = [
      { kind: 'move', unitId: 'a', to: '0,0' },
      { kind: 'undoMove', unitId: 'a' },
      { kind: 'act', unitId: 'a', action: 'attack', target: 'b', data: null },
      { kind: 'wait', unitId: 'a' },
      { kind: 'endPhase' },
    ];
    const byKind = new Map<string, { properties: Record<string, unknown> }>(
      schema.oneOf.map((s) => [s.properties.kind.const, s as { properties: Record<string, unknown> }]),
    );
    expect([...byKind.keys()].sort()).toEqual(samples.map((s) => s.kind).sort());
    for (const s of samples) expect(Object.keys(byKind.get(s.kind)!.properties).sort()).toEqual(Object.keys(s).sort());
  });
});
