/**
 * Seeded mulberry32 generator, same algorithm as Battle-Forge's SeededRng so
 * results match across the engine. The state is a single uint32, so it can be
 * saved and restored to make a battle replay bit-for-bit.
 */
export class TurnRng {
  private state: number;

  constructor(seed = 1337) {
    this.state = seed >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  /** One 0..99 roll succeeds when below `percent` (true probability). */
  chance1rn(percent: number): boolean {
    return this.int(100) < percent;
  }

  /**
   * Two 0..99 rolls averaged must be below `percent` (Fire Emblem style 2RN).
   * High displayed rates hit more often than shown, low ones less often.
   */
  chance2rn(percent: number): boolean {
    const a = this.int(100);
    const b = this.int(100);
    return (a + b) / 2 < percent;
  }

  chance(percent: number, mode: '1rn' | '2rn' = '2rn'): boolean {
    return mode === '2rn' ? this.chance2rn(percent) : this.chance1rn(percent);
  }

  getState(): number {
    return this.state >>> 0;
  }

  setState(state: number): void {
    this.state = state >>> 0;
  }
}

/** Exact probability that a 2RN check with displayed `percent` succeeds, 0..1. */
export function trueHit2rn(percent: number): number {
  let hits = 0;
  for (let a = 0; a < 100; a++) {
    for (let b = 0; b < 100; b++) if ((a + b) / 2 < percent) hits++;
  }
  return hits / 10000;
}
