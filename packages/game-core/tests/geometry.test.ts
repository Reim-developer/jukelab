import { describe, expect, it } from 'vitest';
import { JUKE_MARGIN, classifyDodge, clampToArena, pointSegmentDistance } from '../src/geometry';

describe('pointSegmentDistance', () => {
  it('measures perpendicular distance to the segment body', () => {
    expect(pointSegmentDistance(5, 3, 0, 0, 10, 0)).toBe(3);
  });

  it('clamps to the nearest endpoint past the segment end', () => {
    expect(pointSegmentDistance(13, 4, 0, 0, 10, 0)).toBe(5);
    expect(pointSegmentDistance(-3, -4, 0, 0, 10, 0)).toBe(5);
  });

  it('handles a degenerate segment as a point', () => {
    expect(pointSegmentDistance(3, 4, 0, 0, 0, 0)).toBe(5);
  });

  it('is zero for a point on the segment', () => {
    expect(pointSegmentDistance(5, 0, 0, 0, 10, 0)).toBe(0);
  });
});

describe('classifyDodge', () => {
  const playerRadius = 22;
  const halfWidth = 35; // hit radius = 57, juke radius = 87

  it('is a hit inside the combined radii', () => {
    expect(classifyDodge(0, playerRadius, halfWidth)).toBe('hit');
    expect(classifyDodge(56.9, playerRadius, halfWidth)).toBe('hit');
  });

  it('is a juke exactly at the hit threshold', () => {
    expect(classifyDodge(57, playerRadius, halfWidth)).toBe('juke');
  });

  it('is a juke inside the margin beyond the hit radius', () => {
    expect(classifyDodge(57 + JUKE_MARGIN - 0.1, playerRadius, halfWidth)).toBe('juke');
  });

  it('is clean exactly at the juke threshold', () => {
    expect(classifyDodge(57 + JUKE_MARGIN, playerRadius, halfWidth)).toBe('clean');
  });

  it('is clean well beyond the juke radius', () => {
    expect(classifyDodge(500, playerRadius, halfWidth)).toBe('clean');
  });
});

describe('clampToArena', () => {
  const arena = { x: 40, y: 40, w: 1200, h: 640 };

  it('leaves interior points untouched', () => {
    expect(clampToArena(640, 360, arena)).toEqual({ x: 640, y: 360 });
  });

  it('clamps to the walls with margin', () => {
    expect(clampToArena(-10, 9999, arena, 22)).toEqual({ x: 62, y: 658 });
    expect(clampToArena(9999, -10, arena, 22)).toEqual({ x: 1218, y: 62 });
  });
});
