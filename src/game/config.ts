import type { ChampionDef, DifficultyDef, DifficultyId } from './types';

// Arena and player tuning. The canvas is 1280x720; the playable arena is
// inset by ARENA_INSET on every side.
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const ARENA_INSET = 40;
export const ARENA = {
  x: ARENA_INSET,
  y: ARENA_INSET,
  w: VIEW_W - ARENA_INSET * 2,
  h: VIEW_H - ARENA_INSET * 2,
};

export const PLAYER_RADIUS = 22;
export const PLAYER_SPEED = 350; // px/s
export const MAX_HP = 5;
export const INVULN_SECONDS = 0.6;

// Flash mirrors League of Legends: a long teleport on a 300s cooldown,
// so in this trainer it is a once-per-run lifeline.
export const FLASH_RANGE = 230; // px
export const FLASH_COOLDOWN = 300; // s

// Scoring: survival ticks up continuously, clean dodges and near-miss
// jukes add flat bonuses.
export const SCORE_PER_SECOND = 10;
export const SCORE_DODGE = 50;
export const SCORE_JUKE = 150;
/** A projectile that passes within this many px beyond its hit radius
 *  (without hitting) counts as a juke. */
export const JUKE_MARGIN = 30;

// Difficulty ramp: every RAMP_SECONDS the tier rises — casts get faster,
// projectiles get quicker, and more casters join (capped per difficulty).
export const RAMP_SECONDS = 20;
export const INTERVAL_RAMP = 0.92;
export const INTERVAL_FLOOR = 0.7;
export const SPEED_RAMP_PER_TIER = 15;
export const SPEED_CAP = 1200;
export const CASTER_LIFETIME = 15; // s before a caster rotates out (±3s)

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    castInterval: 2.2,
    lead: 0.0,
    speed: [600, 800],
    width: [30, 55],
    windup: [0.35, 0.45],
    maxCasters: 2,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    castInterval: 1.7,
    lead: 0.35,
    speed: [750, 1000],
    width: [35, 70],
    windup: [0.28, 0.38],
    maxCasters: 3,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    castInterval: 1.3,
    lead: 0.6,
    speed: [900, 1200],
    width: [40, 80],
    windup: [0.25, 0.32],
    maxCasters: 3,
  },
};

/** Champions the player can pick. Icons load from Data Dragon at runtime. */
export const PLAYER_CHAMPIONS: ChampionDef[] = [
  { id: 'Ezreal', name: 'Ezreal', color: 0xd9a441 },
  { id: 'Vayne', name: 'Vayne', color: 0x8e5ea2 },
  { id: 'Lucian', name: 'Lucian', color: 0x4a90d9 },
  { id: 'Kaisa', name: "Kai'Sa", color: 0x9b59b6 },
];

/** Champions that appear as casters. Visual flavor only — every caster
 *  shoots the same generic straight-line projectile. */
export const CASTER_CHAMPIONS: ChampionDef[] = [
  { id: 'Lux', name: 'Lux', color: 0xf5d76e },
  { id: 'Ezreal', name: 'Ezreal', color: 0xd9a441 },
  { id: 'Morgana', name: 'Morgana', color: 0x7d3c98 },
  { id: 'Blitzcrank', name: 'Blitzcrank', color: 0xe67e22 },
  { id: 'Xerath', name: 'Xerath', color: 0x3498db },
  { id: 'Brand', name: 'Brand', color: 0xe74c3c },
  { id: 'Ahri', name: 'Ahri', color: 0xec87bf },
];

export const ALL_CHAMPIONS: ChampionDef[] = [
  ...PLAYER_CHAMPIONS,
  ...CASTER_CHAMPIONS.filter((c) => !PLAYER_CHAMPIONS.some((p) => p.id === c.id)),
];

export function championById(id: string): ChampionDef {
  return ALL_CHAMPIONS.find((c) => c.id === id) ?? PLAYER_CHAMPIONS[0];
}

/** Casters allowed on the arena at a given ramp tier. */
export function desiredCasters(diff: DifficultyDef, tier: number): number {
  const byTier = 1 + (tier >= 2 ? 1 : 0) + (tier >= 4 ? 1 : 0);
  return Math.min(diff.maxCasters, byTier);
}
