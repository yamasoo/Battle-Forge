import type { StrategicFleetUnit } from './campaign';
import type { RegionSpec, SiteSpec, StrategicCommanderSpec } from './pack';

/**
 * Shared 3-Tier Uncontested Region Capture Resolver
 * (extracted from GIN3 / LOGH3 playtest experience).
 *
 * When a single faction's forces enter a region without opposing mobile armies:
 *   1. Neutral or undefended region  -> immediate bloodless capture (`bloodless`)
 *   2. Fortified enemy city/planet   -> auto-resolved landing/siege assault (`auto_assault`)
 *   3. Enemy fortress / stronghold   -> heavy siege assault (`fortress_siege`),
 *      requiring stronger forces and inflicting heavier attrition before falling.
 */

export type UncontestedCaptureTier = 'bloodless' | 'auto_assault' | 'fortress_siege';

export interface UncontestedCaptureResult {
  tier: UncontestedCaptureTier;
  captured: boolean;
  /** Total attacker units/ships lost during the assault. */
  attackerLosses: number;
  /** Remaining regional defence after the assault. */
  remainingDefence: number;
  /** Human-readable battle/occupation log summary. */
  detail: string;
}

function totalFleetUnits(fleet: StrategicFleetUnit): number {
  return fleet.shipsByKind.reduce((acc, n) => acc + Math.max(0, n), 0);
}

function applyProportionalAttrition(fleets: StrategicFleetUnit[], lossFraction: number): number {
  const clamped = Math.max(0, Math.min(0.65, lossFraction));
  let totalLost = 0;
  for (const fl of fleets) {
    if (!fl.alive) continue;
    let remaining = 0;
    for (let i = 0; i < fl.shipsByKind.length; i += 1) {
      const cur = Math.max(0, fl.shipsByKind[i]);
      const lost = Math.min(cur, Math.round(cur * clamped));
      fl.shipsByKind[i] = cur - lost;
      totalLost += lost;
      remaining += fl.shipsByKind[i];
    }
    if (remaining <= 0) {
      fl.alive = false;
    }
  }
  return totalLost;
}

/**
 * Resolve an uncontested entry into `region` by `conquerorFaction`'s `incomingFleets`.
 * Mutates `region.owner`, `region.defence`, matching `sites`, and `incomingFleets` attrition.
 */
export function resolveUncontestedStrategicCapture(params: {
  region: RegionSpec;
  neutralOwnerId: number;
  conquerorFaction: number;
  conquerorName: string;
  incomingFleets: StrategicFleetUnit[];
  regionSites: SiteSpec[];
  factionCommanders?: readonly StrategicCommanderSpec[];
}): UncontestedCaptureResult {
  const {
    region,
    neutralOwnerId,
    conquerorFaction,
    conquerorName,
    incomingFleets,
    regionSites,
    factionCommanders = [],
  } = params;

  const isEnemyOwned = region.owner !== conquerorFaction && region.owner !== neutralOwnerId;
  const enemyFortresses = regionSites.filter(
    (s) => s.isFortress && s.owner !== conquerorFaction && s.owner !== neutralOwnerId && s.defence > 0,
  );
  const enemySites = regionSites.filter(
    (s) => s.owner !== conquerorFaction && s.owner !== neutralOwnerId && s.defence > 0,
  );
  const effectiveSiteDef = enemySites.reduce((acc, s) => acc + s.defence, 0);
  const totalDefence = Math.max(region.defence, effectiveSiteDef);

  // Tier 1: Neutral or completely undefended -> immediate bloodless capture
  if (!isEnemyOwned || totalDefence <= 0) {
    region.owner = conquerorFaction;
    for (const s of regionSites) {
      s.owner = conquerorFaction;
    }
    return {
      tier: 'bloodless',
      captured: true,
      attackerLosses: 0,
      remainingDefence: region.defence,
      detail: `${conquerorName} 無血進駐 ${region.name}`,
    };
  }

  // Compute attacker power with best available commander bonus (occupation / leadership / war)
  const attackerStrength = incomingFleets.reduce((acc, fl) => acc + totalFleetUnits(fl), 0);
  let bestCmdStat = 65;
  for (const cmd of factionCommanders) {
    if (!cmd.alive || cmd.faction !== conquerorFaction) continue;
    const score = Math.max(
      cmd.stats.occupation ?? 0,
      cmd.stats.leadership ?? 0,
      cmd.stats.war ?? 0,
    );
    if (score > bestCmdStat) bestCmdStat = score;
  }
  const cmdMultiplier = 0.75 + (bestCmdStat / 100) * 0.65; // ~1.0x to 1.4x

  // Tier 3: Enemy Fortress / Stronghold
  if (enemyFortresses.length > 0) {
    const fortressDef = enemyFortresses.reduce((acc, s) => acc + s.defence, 0);
    const siegePower = attackerStrength * cmdMultiplier;
    const requiredPower = Math.max(2000, fortressDef * 0.9);
    const ratio = siegePower / Math.max(1, requiredPower);

    if (ratio >= 1.0) {
      const lossFrac = Math.max(0.05, Math.min(0.28, 0.22 / ratio));
      const losses = applyProportionalAttrition(incomingFleets, lossFrac);
      region.owner = conquerorFaction;
      region.defence = Math.max(0, Math.round(region.defence * 0.45));
      for (const s of regionSites) {
        s.owner = conquerorFaction;
        s.defence = Math.max(0, Math.round(s.defence * 0.4));
      }
      return {
        tier: 'fortress_siege',
        captured: true,
        attackerLosses: losses,
        remainingDefence: region.defence,
        detail: `${conquerorName} 強攻要塞 ${enemyFortresses[0].name} 得手，佔領 ${region.name}（攻堅折損 ${losses.toLocaleString()}）`,
      };
    }

    // Fortress holds; attacker suffers siege attrition and chips away fortress defence
    const lossFrac = Math.max(0.08, Math.min(0.25, 0.16 * (1 - ratio * 0.4)));
    const losses = applyProportionalAttrition(incomingFleets, lossFrac);
    const defDamage = Math.max(500, Math.round(siegePower * 0.45));
    for (const f of enemyFortresses) {
      f.defence = Math.max(0, f.defence - defDamage);
    }
    region.defence = Math.max(0, region.defence - Math.round(defDamage * 0.5));
    return {
      tier: 'fortress_siege',
      captured: false,
      attackerLosses: losses,
      remainingDefence: region.defence,
      detail: `${conquerorName} 圍攻 ${region.name} 要塞受挫（削弱城防 ${defDamage.toLocaleString()}、折損 ${losses.toLocaleString()}）`,
    };
  }

  // Tier 2: Fortified enemy city / planet (no fortress)
  const assaultPower = attackerStrength * cmdMultiplier;
  const requiredPower = Math.max(1000, totalDefence * 0.45);
  const ratio = assaultPower / Math.max(1, requiredPower);

  if (ratio >= 1.0) {
    const lossFrac = Math.max(0.02, Math.min(0.16, 0.12 / ratio));
    const losses = applyProportionalAttrition(incomingFleets, lossFrac);
    region.owner = conquerorFaction;
    region.defence = Math.max(0, Math.round(region.defence * 0.55));
    for (const s of regionSites) {
      s.owner = conquerorFaction;
      s.defence = Math.max(0, Math.round(s.defence * 0.55));
    }
    return {
      tier: 'auto_assault',
      captured: true,
      attackerLosses: losses,
      remainingDefence: region.defence,
      detail: `${conquerorName} 強襲攻陷 ${region.name}（城防／登陸戰折損 ${losses.toLocaleString()}）`,
    };
  }

  const lossFrac = Math.max(0.05, Math.min(0.18, 0.12 * (1 - ratio * 0.35)));
  const losses = applyProportionalAttrition(incomingFleets, lossFrac);
  const defDamage = Math.max(400, Math.round(assaultPower * 0.55));
  region.defence = Math.max(0, region.defence - defDamage);
  for (const s of enemySites) {
    s.defence = Math.max(0, s.defence - Math.round(defDamage / enemySites.length));
  }
  return {
    tier: 'auto_assault',
    captured: false,
    attackerLosses: losses,
    remainingDefence: region.defence,
    detail: `${conquerorName} 強攻 ${region.name} 兵力不足受阻（削弱防禦 ${defDamage.toLocaleString()}、折損 ${losses.toLocaleString()}）`,
  };
}
