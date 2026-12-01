import type { Rect } from './types';

// Caster stand positions around the arena. The bottom-center of the
// screen belongs to the ability bar and the top strip belongs to the
// score HUD, so no spawn point may sit inside any HUD footprint
// (inflated by SPAWN_HUD_MARGIN for the token and its name label).

export interface SpawnPoint {
  /** Where the caster stands. */
  x: number;
  y: number;
  /** Off-arena point the caster slides in from / out to. */
  fromX: number;
  fromY: number;
}

/** Clearance kept around the HUD footprint when filtering spawns. */
export const SPAWN_HUD_MARGIN = 34;

function insideInflated(x: number, y: number, rect: Rect, margin: number): boolean {
  return (
    x >= rect.x - margin &&
    x <= rect.x + rect.w + margin &&
    y >= rect.y - margin &&
    y <= rect.y + rect.h + margin
  );
}

/**
 * Stand positions for casters: four corners, left/right midpoints,
 * and top/bottom positions offset from center (the top-center and
 * bottom-center belong to the HUD). Any candidate landing inside an
 * inflated HUD rect is dropped.
 */
export function casterSpawnPoints(arena: Rect, hudRects: Rect[]): SpawnPoint[] {
  const cy = arena.y + arena.h / 2;
  const left = arena.x + 80;
  const right = arena.x + arena.w - 80;
  const top = arena.y + 55;
  const bottom = arena.y + arena.h - 55;
  const off = 80; // how far past the arena edge the slide-in starts

  const candidates: SpawnPoint[] = [
    { x: left, y: top + 25, fromX: arena.x - off, fromY: arena.y - off },
    { x: right, y: top + 25, fromX: arena.x + arena.w + off, fromY: arena.y - off },
    { x: left, y: bottom - 25, fromX: arena.x - off, fromY: arena.y + arena.h + off },
    { x: right, y: bottom - 25, fromX: arena.x + arena.w + off, fromY: arena.y + arena.h + off },
    {
      x: arena.x + arena.w * 0.27,
      y: top + 15,
      fromX: arena.x + arena.w * 0.27,
      fromY: arena.y - off,
    },
    {
      x: arena.x + arena.w * 0.73,
      y: top + 15,
      fromX: arena.x + arena.w * 0.73,
      fromY: arena.y - off,
    },
    {
      x: arena.x + arena.w * 0.27,
      y: bottom,
      fromX: arena.x + arena.w * 0.27,
      fromY: arena.y + arena.h + off,
    },
    {
      x: arena.x + arena.w * 0.73,
      y: bottom,
      fromX: arena.x + arena.w * 0.73,
      fromY: arena.y + arena.h + off,
    },
    { x: left - 25, y: cy, fromX: arena.x - off, fromY: cy },
    { x: right + 25, y: cy, fromX: arena.x + arena.w + off, fromY: cy },
  ];

  return candidates.filter(
    (p) => !hudRects.some((r) => insideInflated(p.x, p.y, r, SPAWN_HUD_MARGIN)),
  );
}
