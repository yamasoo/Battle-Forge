import schema from '../schema/event.schema.json';
import { describe, expect, it } from 'vitest';
import type { EventSpec } from '../src/index.ts';

describe('eventkit JSON Schema stays in sync', () => {
  it('EventSpec', () => {
    const full: Required<EventSpec> = { id: 'e', trigger: { kind: 'chapterStart' }, condition: { flags: [], notFlags: [] }, once: true, actions: [{ kind: 'setFlag', flag: 'x' }] };
    expect(Object.keys(schema.properties).sort()).toEqual(Object.keys(full).sort());
    expect(Object.keys(schema.properties.condition.properties).sort()).toEqual(['flags', 'notFlags']);
  });
});
