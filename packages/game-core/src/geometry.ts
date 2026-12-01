import type { Rect, Vec2 } from './types';

// Collision and arena geometry. Distances are in pixels; the player is
// a circle of PLAYER_RADIUS and projectiles are swept segments.

/** A projectile passing within this many px beyond its hit radius
 *  (without hitting) counts as a juke. */
export const JUKE_MARGIN = 30;

export type DodgeClass = 'hit' | 'juke' | 'clean';

/** Distance from point (px,py) to segment (x1,y1)-(x2,y2). */
export function pointSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Classify a projectile's closest approach to the player center:
 * inside the combined radii is a hit, within JUKE_MARGIN beyond them
 * is a juke, anything farther is a clean dodge. Thresholds are
 * exclusive — exactly at the hit radius is a juke, exactly at the
 * juke radius is clean.
 */
export function classifyDodge(
  minDist: number,
  playerRadius: number,
  halfWidth: number,
): DodgeClass {
  const hitRadius = playerRadius + halfWidth;
  if (minDist < hitRadius) return 'hit';
  if (minDist < hitRadius + JUKE_MARGIN) return 'juke';
  return 'clean';
}

/** Clamp a point inside the arena, keeping `margin` px from the walls. */
export function clampToArena(x: number, y: number, arena: Rect, margin = 0): Vec2 {
  return {
    x: Math.max(arena.x + margin, Math.min(arena.x + arena.w - margin, x)),
    y: Math.max(arena.y + margin, Math.min(arena.y + arena.h - margin, y)),
  };
}
