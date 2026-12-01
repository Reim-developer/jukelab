// Presentation-side tuning: canvas geometry, player feel, scoring.
// Skill data, difficulty math, collision rules and spawn logic live in
// @jukelab/game-core.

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

export const CASTER_LIFETIME = 15; // s before a caster rotates out (±3s)

/** Bottom-center ability-bar footprint in canvas coordinates. Caster
 *  spawn points keep clear of it (see game-core spawn logic). */
export const HUD_RECT = { x: VIEW_W / 2 - 190, y: VIEW_H - 105, w: 380, h: 105 };

/** Top score-HUD strip in canvas coordinates; spawn points keep
 *  clear of it too, so casters never cover the score readouts. */
export const TOP_HUD_RECT = { x: 0, y: 0, w: VIEW_W, h: 64 };

/** Every HUD footprint caster spawns must avoid. */
export const HUD_RECTS = [HUD_RECT, TOP_HUD_RECT];
