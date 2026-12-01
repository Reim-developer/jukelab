import type { DifficultyId, SkillDef } from './types';

// Ambush mode rules: random enemy ambushes against a 100 HP pool with
// per-skill damage, health regen, and LoL-style pings. All randomness
// flows through an injected RNG so the director is unit-testable; the
// web scene passes Math.random.

/** Random source returning values in [0, 1). */
export type Rng = () => number;

/** Ambush health pool (Trainer uses 5 one-hit pips instead). */
export const AMBU_MAX_HP = 100;
/** Seconds without taking damage before regen starts. */
export const REGEN_DELAY_S = 5;
/** Health regenerated per second once regen is active. */
export const REGEN_PER_S = 2;
/** Fraction of an AoE radius that counts as a center hit. */
export const CENTER_FRACTION = 0.4;
/** Seconds between the danger ping and the ambusher's arrival. */
export const DANGER_PING_LEAD_S = 1;

/** Mean seconds between ambush spawns at run start / at full pressure. */
export const SPAWN_GAP_START_S = 6;
export const SPAWN_GAP_END_S = 2.5;
/** Survival time at which spawn pressure reaches its floor. */
export const SPAWN_RAMP_S = 180;

const GAP_SCALE: Record<DifficultyId, number> = {
  easy: 1.35,
  normal: 1,
  hard: 0.75,
};

/** Mean gap between ambush spawns at a survival time, before jitter. */
export function ambushMeanGapS(elapsedS: number, difficulty: DifficultyId): number {
  const k = Math.min(1, Math.max(0, elapsedS) / SPAWN_RAMP_S);
  const mean = SPAWN_GAP_START_S + (SPAWN_GAP_END_S - SPAWN_GAP_START_S) * k;
  return mean * GAP_SCALE[difficulty];
}

/** Seconds until the next ambush spawn, jittered ±40% around the mean. */
export function ambushSpawnGapS(elapsedS: number, difficulty: DifficultyId, rng: Rng): number {
  return ambushMeanGapS(elapsedS, difficulty) * (0.6 + 0.8 * rng());
}

/** Ambushers allowed on the arena at once at a survival time. */
export function ambushMaxCasters(elapsedS: number, difficulty: DifficultyId): number {
  const base = elapsedS < 30 ? 1 : elapsedS < 90 ? 2 : 3;
  if (difficulty === 'easy') return Math.min(base, 2);
  if (difficulty === 'hard') return base + 1;
  return base;
}

/** Seconds an ambusher stays before leaving, 6-12s. */
export function ambusherLifetimeS(rng: Rng): number {
  return 6 + rng() * 6;
}

/**
 * Health after one regen step. Regen only ticks once the player has
 * gone REGEN_DELAY_S without taking damage; death (hp <= 0) is the
 * caller's concern.
 */
export function regenHp(hp: number, sinceDamageS: number, dtS: number): number {
  if (sinceDamageS < REGEN_DELAY_S) return hp;
  return Math.min(AMBU_MAX_HP, hp + REGEN_PER_S * dtS);
}

/**
 * Damage a skill deals in Ambush mode. AoE skills with a center sweet
 * spot deal centerDamage when the player is within CENTER_FRACTION of
 * the radius from the blast center (centerDist in px).
 */
export function damageFor(skill: SkillDef, centerDist?: number): number {
  if (
    skill.centerDamage !== undefined &&
    skill.radius !== undefined &&
    centerDist !== undefined &&
    centerDist <= skill.radius * CENTER_FRACTION
  ) {
    return skill.centerDamage;
  }
  return skill.damage;
}

/** LoL-style pings. Danger is spawn-tied; the rest are ambient noise. */
export type PingKind = 'missing' | 'danger' | 'onmyway' | 'assist' | 'retreat';

/** One scheduled ambient ping: when it fires, what it is, burst size. */
export interface AmbientPing {
  /** Seconds until the ping fires. */
  delayS: number;
  kind: PingKind;
  /** Extra staggered pings after the first (3-5 for "?" spam, else 0). */
  burst: number;
}

const AMBIENT_WEIGHTS: { kind: PingKind; weight: number }[] = [
  { kind: 'missing', weight: 0.45 },
  { kind: 'onmyway', weight: 0.2 },
  { kind: 'assist', weight: 0.15 },
  { kind: 'retreat', weight: 0.2 },
];

/** Chance a missing ping escalates into a "?" spam burst. */
export const PING_BURST_CHANCE = 0.3;

/** Plan the next ambient ping: 3-11s out, weighted kind, maybe a burst. */
export function nextAmbientPing(rng: Rng): AmbientPing {
  const delayS = 3 + rng() * 8;
  let roll = rng();
  let kind: PingKind = 'missing';
  for (const entry of AMBIENT_WEIGHTS) {
    if (roll < entry.weight) {
      kind = entry.kind;
      break;
    }
    roll -= entry.weight;
  }
  let burst = 0;
  if (kind === 'missing' && rng() < PING_BURST_CHANCE) {
    burst = 3 + Math.floor(rng() * 3);
  }
  return { delayS, kind, burst };
}
