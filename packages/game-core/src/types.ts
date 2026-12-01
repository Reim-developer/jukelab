// Shared shapes for the trainer: difficulties, champions, skills and
// run statistics. Pure data — no rendering or platform types.

export type DifficultyId = 'easy' | 'normal' | 'hard';

/** Game modes: the structured Trainer ramp and the Ambush survival mode. */
export type GameModeId = 'trainer' | 'ambush';

export type ChampionId =
  | 'Ezreal'
  | 'Vayne'
  | 'Lucian'
  | 'Kaisa'
  | 'Lux'
  | 'Morgana'
  | 'Blitzcrank'
  | 'Thresh'
  | 'Xerath'
  | 'Brand'
  | 'Ahri';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChampionDef {
  id: ChampionId;
  name: string;
  /** Accent color (0xRRGGBB) used for fallback tokens and UI chips. */
  color: number;
}

export interface DifficultyDef {
  id: DifficultyId;
  label: string;
  /** Base seconds between casts for one caster (randomized ±20% per cast). */
  castInterval: number;
  /** Fraction of predicted player movement added to the aim point. */
  lead: number;
  /** Multiplier on every skill's base projectile speed. */
  speedMul: number;
  /** Multiplier on every skill's base wind-up (and AoE delay). */
  windupMul: number;
  /** Caster count by ramp tier; the last entry repeats for higher tiers. */
  castersByTier: number[];
}

/** Alias matching the difficulty table's role in the API. */
export type Difficulty = DifficultyDef;

/** How a skill travels: a straight-line projectile or a ground AoE. */
export type SkillKind = 'line' | 'aoe';

/** One champion's signature skillshot, tuned for the trainer. */
export interface SkillDef {
  id: string;
  championId: ChampionId;
  /** Ability slot letter, e.g. 'Q'. */
  key: string;
  name: string;
  /** Label used in stats, e.g. 'Lux Q'. */
  display: string;
  kind: SkillKind;
  /** Projectile speed, px/s (line skills). */
  speed: number;
  /** Projectile width, px (line skills). */
  width: number;
  /** Cast wind-up, seconds (line skills). */
  windup: number;
  /** Max travel distance, px (line skills). */
  range: number;
  /** Damage dealt on hit in Ambush mode (Trainer uses 1 HP per hit). */
  damage: number;
  /** Ambush damage on a center hit (AoE skills with a sweet spot). */
  centerDamage?: number;
  /** Blast radius, px (AoE skills). */
  radius?: number;
  /** Telegraph duration before the blast, seconds (AoE skills). */
  delay?: number;
  /** Root duration on hit, seconds. Rooted players cannot move or Flash. */
  root?: number;
  /** On hit, pull the player to the caster (Blitzcrank Q). */
  pull?: boolean;
  /** On hit, drag the player partway to the caster (Thresh Q). */
  drag?: boolean;
  /** Projectile flies out, then returns to the caster (Ahri Q). */
  returns?: boolean;
  /** Projectile passes through the player instead of stopping (Ahri Q). */
  pierce?: boolean;
  /** Core projectile color (0xRRGGBB). */
  color: number;
  /** Glow and trail color (0xRRGGBB). */
  glowColor: number;
  /** Base pitch of the cast sound, Hz. */
  castPitch: number;
}

/** Live values the HUD renders. */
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
  mode: GameModeId;
  survivalMs: number;
  score: number;
  jukes: number;
  dodges: number;
  hits: number;
  /** Hits taken keyed by skill label, e.g. 'Morgana Q'. */
  hitsBySkill: Record<string, number>;
  /** Ambush only: damage taken keyed by skill label. */
  damageBySkill?: Record<string, number>;
  /** Champion who landed the most hits, for the game-over backdrop. */
  topHitter: ChampionId | null;
  avgReactionMs: number | null;
  bestReactionMs: number | null;
}
