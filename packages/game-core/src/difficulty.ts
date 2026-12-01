import type { DifficultyDef, DifficultyId } from './types';

// Difficulty table and ramp math. Every 15 seconds the tier rises:
// cast intervals shrink, projectiles speed up, wind-ups shorten, more
// casters join, and from tier 3 casters sometimes combo their casts.

export const RAMP_MS = 15_000;
export const INTERVAL_RAMP = 0.9;
export const INTERVAL_FLOOR_MS = 650;
export const SPEED_RAMP_PER_TIER = 0.04; // +4% projectile speed per tier
export const WINDUP_RAMP = 0.97; // wind-up x0.97 per tier
export const WINDUP_FLOOR_MS = 180;
export const COMBO_MIN_TIER = 3;
export const COMBO_CHANCE = 0.25;
export const COMBO_DELAY_MS = 350;

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    castInterval: 2.2,
    lead: 0.0,
    speedMul: 0.85,
    windupMul: 1.25,
    castersByTier: [1, 1, 2],
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    castInterval: 1.7,
    lead: 0.5,
    speedMul: 1.0,
    windupMul: 1.0,
    castersByTier: [1, 2, 2, 3],
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    castInterval: 1.3,
    lead: 0.65,
    speedMul: 1.15,
    windupMul: 0.85,
    castersByTier: [2, 2, 3],
  },
};

/** Ramp tier at a point in the run (tier 0 for the first 15 seconds). */
export function tierAt(elapsedMs: number): number {
  return Math.floor(Math.max(0, elapsedMs) / RAMP_MS);
}

/** Base interval between one caster's casts, before ±20% randomization. */
export function castIntervalMs(difficulty: DifficultyDef, tier: number): number {
  return Math.max(
    INTERVAL_FLOOR_MS,
    difficulty.castInterval * 1000 * Math.pow(INTERVAL_RAMP, tier),
  );
}

/** Multiplier applied to a skill's base projectile speed. */
export function speedMultiplier(difficulty: DifficultyDef, tier: number): number {
  return difficulty.speedMul * (1 + SPEED_RAMP_PER_TIER * tier);
}

/** Multiplier applied to a skill's base wind-up (before the floor). */
export function windupMultiplier(difficulty: DifficultyDef, tier: number): number {
  return difficulty.windupMul * Math.pow(WINDUP_RAMP, tier);
}

/** Effective wind-up (or AoE delay) in ms, floored at WINDUP_FLOOR_MS. */
export function windupMs(baseSeconds: number, difficulty: DifficultyDef, tier: number): number {
  return Math.max(WINDUP_FLOOR_MS, baseSeconds * 1000 * windupMultiplier(difficulty, tier));
}

/** Fraction of predicted player movement added to the aim point. */
export function leadFactor(difficulty: DifficultyDef): number {
  return difficulty.lead;
}

/** Casters allowed on the arena at a given ramp tier. */
export function maxCasters(difficulty: DifficultyDef, tier: number): number {
  const idx = Math.min(tier, difficulty.castersByTier.length - 1);
  return difficulty.castersByTier[idx]!;
}

/** Chance that a cast is followed by a combo cast from another caster. */
export function comboChance(tier: number): number {
  return tier >= COMBO_MIN_TIER ? COMBO_CHANCE : 0;
}
