import type { FormationEntity } from '../types';

export interface TrailNode {
  x: number;
  y: number;
  angle: number;
  width: number;
  age: number;
  maxAge: number;
}

export class TrailSystem {
  private trails = new Map<string, TrailNode[]>();
  private sampleAccum = 0;

  public clear(): void {
    this.trails.clear();
    this.sampleAccum = 0;
  }

  public update(entities: FormationEntity[], simDt: number): void {
    this.sampleAccum += simDt;
    const shouldSample = this.sampleAccum >= 0.35;
    if (shouldSample) this.sampleAccum = 0;

    for (const ent of entities) {
      let arr = this.trails.get(ent.id);
      if (!arr) {
        arr = [];
        this.trails.set(ent.id, arr);
      }

      // Age existing nodes
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].age += simDt;
        if (arr[i].age >= arr[i].maxAge) {
          arr.splice(i, 1);
        }
      }

      if (shouldSample && ent.alive) {
        const speed = Math.hypot(ent.transform.vx, ent.transform.vy);
        if (speed > 0.6) {
          const tailDist = ent.geometry.currentLength * 0.45;
          arr.push({
            x: ent.transform.x - Math.cos(ent.transform.angle) * tailDist,
            y: ent.transform.y - Math.sin(ent.transform.angle) * tailDist,
            angle: ent.transform.angle,
            width: ent.geometry.currentWidth,
            age: 0,
            maxAge: ent.domain === 'land' ? 8.0 : 28.0,
          });
          if (arr.length > 48) arr.shift();
        }
      }
    }
  }

  public getTrail(entityId: string): TrailNode[] {
    return this.trails.get(entityId) ?? [];
  }
}
