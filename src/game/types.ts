// Shared types for the React UI, the Phaser scene, and the store bridge.

export type DifficultyId = 'easy' | 'normal' | 'hard';

export type ChampionId =
  | 'Ezreal'
  | 'Vayne'
  | 'Lucian'
  | 'Kaisa'
  | 'Lux'
  | 'Morgana'
  | 'Blitzcrank'
  | 'Xerath'
  | 'Brand'
  | 'Ahri';

export type Phase = 'menu' | 'playing' | 'paused' | 'gameover';

export interface ChampionDef {
  id: ChampionId;
  name: string;
  /** Accent color used for the offline fallback token. */
  color: number;
}

export interface DifficultyDef {
  id: DifficultyId;
  label: string;
  /** Base seconds between casts for one caster (randomized ±20% per cast). */
  castInterval: number;
  /** Fraction of predicted player movement added to the aim point. */
  lead: number;
  /** Projectile speed range, px/s. */
  speed: [number, number];
  /** Projectile width range, px. */
  width: [number, number];
  /** Cast wind-up range, seconds. The line indicator shows during wind-up. */
  windup: [number, number];
  /** Most casters allowed on the arena at once. */
  maxCasters: number;
}

/** Live values the HUD renders. Written by the Phaser scene. */
export interface HudState {
  hp: number;
  maxHp: number;
  /** Seconds until Flash is ready again (0 = ready). */
  flashCdRemaining: number;
  flashCdTotal: number;
  elapsedMs: number;
  score: number;
  jukes: number;
  avgReactionMs: number | null;
  tier: number;
}

/** Final numbers for one finished run. */
export interface GameStats {
  survivalMs: number;
  score: number;
  jukes: number;
  dodges: number;
  hits: number;
  hitsByCaster: Record<string, number>;
  avgReactionMs: number | null;
  bestReactionMs: number | null;
}
