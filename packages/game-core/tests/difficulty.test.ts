import { describe, expect, it } from 'vitest';
import {
  COMBO_CHANCE,
  DIFFICULTIES,
  INTERVAL_FLOOR_MS,
  RAMP_MS,
  WINDUP_FLOOR_MS,
  castIntervalMs,
  comboChance,
  leadFactor,
  maxCasters,
  speedMultiplier,
  tierAt,
  windupMs,
  windupMultiplier,
} from '../src/difficulty';

const { easy, normal, hard } = DIFFICULTIES;

describe('tierAt', () => {
  it('starts at tier 0 and steps every 15 seconds', () => {
    expect(tierAt(0)).toBe(0);
    expect(tierAt(RAMP_MS - 1)).toBe(0);
    expect(tierAt(RAMP_MS)).toBe(1);
    expect(tierAt(RAMP_MS * 3)).toBe(3);
    expect(tierAt(RAMP_MS * 10 + 1)).toBe(10);
  });

  it('never goes negative', () => {
    expect(tierAt(-500)).toBe(0);
  });
});

describe('castIntervalMs', () => {
  it('starts at the difficulty base interval', () => {
    expect(castIntervalMs(normal, 0)).toBe(1700);
    expect(castIntervalMs(easy, 0)).toBe(2200);
    expect(castIntervalMs(hard, 0)).toBe(1300);
  });

  it('shrinks 10% per tier', () => {
    expect(castIntervalMs(normal, 1)).toBeCloseTo(1530);
    expect(castIntervalMs(normal, 2)).toBeCloseTo(1377);
  });

  it('floors at 650ms', () => {
    expect(castIntervalMs(hard, 30)).toBe(INTERVAL_FLOOR_MS);
    expect(castIntervalMs(normal, 50)).toBe(INTERVAL_FLOOR_MS);
  });
});

describe('speed and windup scaling', () => {
  it('speed multiplier combines difficulty and +4% per tier', () => {
    expect(speedMultiplier(normal, 0)).toBe(1);
    expect(speedMultiplier(normal, 5)).toBeCloseTo(1.2);
    expect(speedMultiplier(hard, 0)).toBe(1.15);
    expect(speedMultiplier(easy, 10)).toBeCloseTo(0.85 * 1.4);
  });

  it('windup multiplier decays 3% per tier', () => {
    expect(windupMultiplier(normal, 0)).toBe(1);
    expect(windupMultiplier(normal, 4)).toBeCloseTo(Math.pow(0.97, 4));
    expect(windupMultiplier(easy, 0)).toBe(1.25);
  });

  it('windupMs applies the multiplier and floors at 180ms', () => {
    expect(windupMs(0.35, normal, 0)).toBe(350);
    expect(windupMs(0.35, hard, 0)).toBeCloseTo(297.5);
    expect(windupMs(0.22, hard, 40)).toBe(WINDUP_FLOOR_MS);
  });
});

describe('leadFactor', () => {
  it('matches the difficulty table', () => {
    expect(leadFactor(easy)).toBe(0);
    expect(leadFactor(normal)).toBe(0.5);
    expect(leadFactor(hard)).toBe(0.65);
  });
});

describe('maxCasters', () => {
  it('Normal: 1, then 2 from tier 1, 3 from tier 3', () => {
    expect(maxCasters(normal, 0)).toBe(1);
    expect(maxCasters(normal, 1)).toBe(2);
    expect(maxCasters(normal, 2)).toBe(2);
    expect(maxCasters(normal, 3)).toBe(3);
    expect(maxCasters(normal, 99)).toBe(3);
  });

  it('Hard starts with 2 and reaches 3 at tier 2', () => {
    expect(maxCasters(hard, 0)).toBe(2);
    expect(maxCasters(hard, 1)).toBe(2);
    expect(maxCasters(hard, 2)).toBe(3);
  });

  it('Easy caps at 2 from tier 2', () => {
    expect(maxCasters(easy, 0)).toBe(1);
    expect(maxCasters(easy, 1)).toBe(1);
    expect(maxCasters(easy, 2)).toBe(2);
    expect(maxCasters(easy, 99)).toBe(2);
  });
});

describe('comboChance', () => {
  it('is zero before tier 3 and 25% from tier 3', () => {
    expect(comboChance(0)).toBe(0);
    expect(comboChance(2)).toBe(0);
    expect(comboChance(3)).toBe(COMBO_CHANCE);
    expect(comboChance(10)).toBe(0.25);
  });
});
