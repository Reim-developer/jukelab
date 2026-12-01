import { describe, expect, it } from 'vitest';
import { CASTER_CHAMPIONS, SKILLS, skillFor } from '../src/skills';

describe('skill table', () => {
  it('defines a skill for every caster champion', () => {
    for (const champ of CASTER_CHAMPIONS) {
      expect(SKILLS[champ.id], champ.id).toBeDefined();
      expect(skillFor(champ.id).championId).toBe(champ.id);
    }
  });

  it('has exactly the 8 signature skills', () => {
    expect(Object.keys(SKILLS)).toHaveLength(8);
  });

  it('line skills have positive speed, width, windup and range', () => {
    for (const skill of Object.values(SKILLS)) {
      if (!skill || skill.kind !== 'line') continue;
      expect(skill.speed, skill.id).toBeGreaterThan(0);
      expect(skill.width, skill.id).toBeGreaterThan(0);
      expect(skill.windup, skill.id).toBeGreaterThan(0);
      expect(skill.range, skill.id).toBeGreaterThan(0);
    }
  });

  it('AoE skills have positive radius and delay', () => {
    const aoes = Object.values(SKILLS).filter((s) => s?.kind === 'aoe');
    expect(aoes.map((s) => s?.id).sort()).toEqual(['BrandW', 'XerathW']);
    for (const skill of aoes) {
      expect(skill?.radius).toBeGreaterThan(0);
      expect(skill?.delay).toBeGreaterThan(0);
    }
  });

  it('flags roots, pull, drag and return on the right skills', () => {
    expect(SKILLS.Lux?.root).toBe(0.9);
    expect(SKILLS.Morgana?.root).toBe(1.3);
    expect(SKILLS.Blitzcrank?.pull).toBe(true);
    expect(SKILLS.Thresh?.drag).toBe(true);
    expect(SKILLS.Ahri?.returns).toBe(true);
    expect(SKILLS.Ahri?.pierce).toBe(true);
    expect(SKILLS.Ezreal?.root).toBeUndefined();
    expect(SKILLS.Ezreal?.pull).toBeUndefined();
  });

  it('matches the briefed tuning for headline skills', () => {
    expect(SKILLS.Lux).toMatchObject({ speed: 720, width: 70, windup: 0.35, range: 950 });
    expect(SKILLS.Ezreal).toMatchObject({ speed: 1050, width: 40, windup: 0.22, range: 1000 });
    expect(SKILLS.Morgana).toMatchObject({ speed: 520, width: 95, windup: 0.4, range: 900 });
    expect(SKILLS.Blitzcrank).toMatchObject({ speed: 1150, width: 36, windup: 0.3, range: 980 });
    expect(SKILLS.Thresh).toMatchObject({ speed: 950, width: 36, windup: 0.38, range: 950 });
    expect(SKILLS.Xerath).toMatchObject({ radius: 95, delay: 0.75 });
    expect(SKILLS.Brand).toMatchObject({ radius: 82, delay: 0.55 });
    expect(SKILLS.Ahri).toMatchObject({ speed: 820, width: 54, windup: 0.28, range: 880 });
  });

  it('every skill carries a display label with its key', () => {
    for (const skill of Object.values(SKILLS)) {
      expect(skill?.display).toContain(skill?.key ?? '');
    }
  });
});
