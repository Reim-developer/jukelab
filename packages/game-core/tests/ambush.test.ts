import { describe, expect, it } from 'vitest';
import {
  AMBU_MAX_HP,
  CENTER_FRACTION,
  DANGER_PING_LEAD_S,
  REGEN_DELAY_S,
  REGEN_PER_S,
  ambushMaxCasters,
  ambushMeanGapS,
  ambushSpawnGapS,
  ambusherLifetimeS,
  damageFor,
  nextAmbientPing,
  regenHp,
  type Rng,
} from '../src/ambush';
import { SKILLS } from '../src/skills';

/** RNG that replays a fixed sequence (then keeps returning the last). */
function scripted(values: number[]): Rng {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)]!;
}

describe('ambush damage', () => {
  it('carries the agreed per-skill damage values', () => {
    expect(SKILLS.Ezreal?.damage).toBe(10);
    expect(SKILLS.Ahri?.damage).toBe(12);
    expect(SKILLS.Lux?.damage).toBe(15);
    expect(SKILLS.Morgana?.damage).toBe(20);
    expect(SKILLS.Blitzcrank?.damage).toBe(20);
    expect(SKILLS.Thresh?.damage).toBe(20);
    expect(SKILLS.Xerath?.damage).toBe(25);
    expect(SKILLS.Xerath?.centerDamage).toBe(35);
    expect(SKILLS.Brand?.damage).toBe(25);
  });

  it('keeps every damage value inside 10-40', () => {
    for (const skill of Object.values(SKILLS)) {
      expect(skill?.damage, skill?.id).toBeGreaterThanOrEqual(10);
      expect(skill?.damage, skill?.id).toBeLessThanOrEqual(40);
      if (skill?.centerDamage !== undefined) {
        expect(skill.centerDamage).toBeLessThanOrEqual(40);
      }
    }
  });

  it('pays center damage only inside the center fraction', () => {
    const xerath = SKILLS.Xerath!;
    const radius = xerath.radius!;
    expect(damageFor(xerath, 0)).toBe(35);
    expect(damageFor(xerath, radius * CENTER_FRACTION)).toBe(35);
    expect(damageFor(xerath, radius * CENTER_FRACTION + 1)).toBe(25);
    expect(damageFor(xerath)).toBe(25);
    expect(damageFor(SKILLS.Brand!, 0)).toBe(25);
    expect(damageFor(SKILLS.Lux!)).toBe(15);
  });
});

describe('ambush spawn director', () => {
  it('shrinks the mean gap from 6s to 2.5s over 180s', () => {
    expect(ambushMeanGapS(0, 'normal')).toBeCloseTo(6);
    expect(ambushMeanGapS(90, 'normal')).toBeCloseTo(4.25);
    expect(ambushMeanGapS(180, 'normal')).toBeCloseTo(2.5);
    expect(ambushMeanGapS(600, 'normal')).toBeCloseTo(2.5);
    expect(ambushMeanGapS(0, 'normal')).toBeGreaterThan(ambushMeanGapS(180, 'normal'));
  });

  it('scales the gap by difficulty', () => {
    expect(ambushMeanGapS(60, 'easy')).toBeGreaterThan(ambushMeanGapS(60, 'normal'));
    expect(ambushMeanGapS(60, 'normal')).toBeGreaterThan(ambushMeanGapS(60, 'hard'));
  });

  it('jitters the gap within ±40% of the mean', () => {
    const mean = ambushMeanGapS(0, 'normal');
    expect(ambushSpawnGapS(0, 'normal', () => 0)).toBeCloseTo(mean * 0.6);
    expect(ambushSpawnGapS(0, 'normal', () => 0.5)).toBeCloseTo(mean);
    expect(ambushSpawnGapS(0, 'normal', () => 0.999)).toBeLessThanOrEqual(mean * 1.4);
    expect(ambushSpawnGapS(0, 'normal', () => 0.999)).toBeGreaterThan(mean);
  });

  it('caps concurrent casters by survival time and difficulty', () => {
    expect(ambushMaxCasters(0, 'normal')).toBe(1);
    expect(ambushMaxCasters(29, 'normal')).toBe(1);
    expect(ambushMaxCasters(30, 'normal')).toBe(2);
    expect(ambushMaxCasters(89, 'normal')).toBe(2);
    expect(ambushMaxCasters(90, 'normal')).toBe(3);
    expect(ambushMaxCasters(300, 'normal')).toBe(3);
    expect(ambushMaxCasters(300, 'easy')).toBe(2);
    expect(ambushMaxCasters(0, 'hard')).toBe(2);
    expect(ambushMaxCasters(90, 'hard')).toBe(4);
  });

  it('keeps ambusher lifetimes inside 6-12s', () => {
    expect(ambusherLifetimeS(() => 0)).toBe(6);
    expect(ambusherLifetimeS(() => 0.5)).toBe(9);
    expect(ambusherLifetimeS(() => 0.999)).toBeLessThan(12);
    expect(ambusherLifetimeS(() => 0.999)).toBeGreaterThan(11);
  });
});

describe('ambush regen', () => {
  it('does not regen before the delay', () => {
    expect(regenHp(50, REGEN_DELAY_S - 0.1, 1)).toBe(50);
    expect(regenHp(50, 0, 1)).toBe(50);
  });

  it('regens 2 HP/s after 5s untouched, capped at max', () => {
    expect(regenHp(50, REGEN_DELAY_S, 1)).toBe(50 + REGEN_PER_S);
    expect(regenHp(50, 30, 0.5)).toBe(51);
    expect(regenHp(99.5, 30, 1)).toBe(AMBU_MAX_HP);
    expect(regenHp(AMBU_MAX_HP, 30, 1)).toBe(AMBU_MAX_HP);
  });
});

describe('ambush pings', () => {
  it('warns one second before an ambusher arrives', () => {
    expect(DANGER_PING_LEAD_S).toBe(1);
  });

  it('schedules ambient pings 3-11s out', () => {
    expect(nextAmbientPing(scripted([0, 0.5])).delayS).toBe(3);
    expect(nextAmbientPing(scripted([0.999, 0.5])).delayS).toBeLessThan(11);
    expect(nextAmbientPing(scripted([0.999, 0.5])).delayS).toBeGreaterThan(10);
  });

  it('picks kinds by weight and never plans a danger ping', () => {
    expect(nextAmbientPing(scripted([0.5, 0.1])).kind).toBe('missing');
    expect(nextAmbientPing(scripted([0.5, 0.5])).kind).toBe('onmyway');
    expect(nextAmbientPing(scripted([0.5, 0.7])).kind).toBe('assist');
    expect(nextAmbientPing(scripted([0.5, 0.9])).kind).toBe('retreat');
  });

  it('bursts 3-5 extra pings only on a triggered missing ping', () => {
    // delay roll, kind roll (missing), burst-chance roll (hit), size roll.
    expect(nextAmbientPing(scripted([0.5, 0.1, 0.1, 0])).burst).toBe(3);
    expect(nextAmbientPing(scripted([0.5, 0.1, 0.1, 0.5])).burst).toBe(4);
    expect(nextAmbientPing(scripted([0.5, 0.1, 0.1, 0.99])).burst).toBe(5);
    // Missing without the burst roll, and other kinds, stay single.
    expect(nextAmbientPing(scripted([0.5, 0.1, 0.9])).burst).toBe(0);
    expect(nextAmbientPing(scripted([0.5, 0.5])).burst).toBe(0);
    expect(nextAmbientPing(scripted([0.5, 0.9])).burst).toBe(0);
  });
});
