import { describe, expect, it } from 'vitest';
import { SPAWN_HUD_MARGIN, casterSpawnPoints } from '../src/spawn';
import type { Rect } from '../src/types';

// Mirrors the web app's canvas geometry (1280x720, arena inset 40).
const ARENA: Rect = { x: 40, y: 40, w: 1200, h: 640 };
const BOTTOM_HUD: Rect = { x: 450, y: 615, w: 380, h: 105 };
const TOP_HUD: Rect = { x: 0, y: 0, w: 1280, h: 64 };

function insideInflated(x: number, y: number, r: Rect): boolean {
  const m = SPAWN_HUD_MARGIN;
  return x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;
}

describe('casterSpawnPoints', () => {
  const points = casterSpawnPoints(ARENA, [BOTTOM_HUD, TOP_HUD]);

  it('keeps every point clear of the bottom ability-bar footprint', () => {
    for (const p of points) {
      expect(insideInflated(p.x, p.y, BOTTOM_HUD)).toBe(false);
    }
  });

  it('keeps every point clear of the top score-HUD strip', () => {
    for (const p of points) {
      expect(insideInflated(p.x, p.y, TOP_HUD)).toBe(false);
    }
  });

  it('has no top-center point covering the score readouts', () => {
    const cx = ARENA.x + ARENA.w / 2;
    const topCenter = points.filter(
      (p) => p.y <= ARENA.y + 120 && Math.abs(p.x - cx) < 100,
    );
    expect(topCenter).toHaveLength(0);
  });

  it('still offers top positions offset from center', () => {
    const topPoints = points.filter((p) => p.y <= ARENA.y + 120);
    expect(topPoints.length).toBeGreaterThanOrEqual(2);
  });

  it('offers at least eight stand positions around the arena', () => {
    expect(points.length).toBeGreaterThanOrEqual(8);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(ARENA.x);
      expect(p.x).toBeLessThanOrEqual(ARENA.x + ARENA.w);
      expect(p.y).toBeGreaterThanOrEqual(ARENA.y);
      expect(p.y).toBeLessThanOrEqual(ARENA.y + ARENA.h);
    }
  });
});
