import type { CombatEvent, CombatEventType, FactionId, VisualCue } from '../types';

export type EventSubscriber = (event: CombatEvent) => void;

export class CombatEventBus {
  private nextId = 1;
  private log: CombatEvent[] = [];
  private subscribers = new Set<EventSubscriber>();
  private maxLogSize: number;

  constructor(maxLogSize = 120) {
    this.maxLogSize = maxLogSize;
  }

  subscribe(fn: EventSubscriber): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  emit(payload: {
    time: number;
    type: CombatEventType;
    faction?: FactionId;
    entityId: string;
    targetId?: string;
    subsystem?: string;
    severity: number;
    text: string;
    focusWeight: number;
    x: number;
    y: number;
  }): CombatEvent {
    const event: CombatEvent = {
      id: this.nextId++,
      ...payload,
    };
    this.log.push(event);
    if (this.log.length > this.maxLogSize) {
      this.log.shift();
    }
    for (const fn of this.subscribers) {
      fn(event);
    }
    return event;
  }

  getRecent(limit = 30): CombatEvent[] {
    if (this.log.length <= limit) return [...this.log];
    return this.log.slice(this.log.length - limit);
  }

  getHighestFocusSince(sinceTime: number): CombatEvent | null {
    let best: CombatEvent | null = null;
    for (let i = this.log.length - 1; i >= 0; i--) {
      const ev = this.log[i];
      if (ev.time < sinceTime) break;
      if (!best || ev.focusWeight > best.focusWeight) {
        best = ev;
      }
    }
    return best;
  }

  clear(): void {
    this.log = [];
  }
}

/** Fire-and-forget channel for presentation cues; nothing is retained. */
export class VisualCueBus {
  private subscribers = new Set<(cue: VisualCue) => void>();

  subscribe(fn: (cue: VisualCue) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  emit(cue: VisualCue): void {
    for (const fn of this.subscribers) fn(cue);
  }
}
