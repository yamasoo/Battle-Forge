import type { FloatingText, ImpactEffect, VisualCue } from '../types';

const MAX_TEXTS = 60;
const MAX_IMPACTS = 140;

function ageOut(items: Array<{ age: number; duration: number }>, dt: number): void {
  for (let i = items.length - 1; i >= 0; i--) {
    items[i].age += dt;
    if (items[i].age >= items[i].duration) items.splice(i, 1);
  }
}

/** Turns the simulation's presentation cues into short-lived labels and effects. */
export class EffectLayer {
  public texts: FloatingText[] = [];
  public impacts: ImpactEffect[] = [];

  public readonly handleCue = (cue: VisualCue): void => {
    if (cue.type === 'text') {
      if (cue.chance !== undefined && Math.random() >= cue.chance) return;
      const { text, x, y, color, scale } = cue;
      this.texts.push({ text, x, y, color, scale, age: 0, duration: 2.4 });
      if (this.texts.length > MAX_TEXTS) this.texts.shift();
      return;
    }
    const jitter = cue.jitter ?? 0;
    this.impacts.push({
      kind: cue.kind,
      x: cue.x + (Math.random() * 2 - 1) * jitter,
      y: cue.y + (Math.random() * 2 - 1) * jitter,
      radius: cue.radius,
      angle: cue.angle,
      age: 0,
      duration: cue.duration,
    });
    if (this.impacts.length > MAX_IMPACTS) this.impacts.shift();
  };

  public update(dt: number): void {
    ageOut(this.texts, dt);
    ageOut(this.impacts, dt);
  }

  public clear(): void {
    this.texts = [];
    this.impacts = [];
  }
}
