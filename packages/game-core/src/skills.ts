import type { ChampionDef, ChampionId, SkillDef } from './types';

// Champion rosters and signature skillshots. Each caster champion casts
// exactly one skill; speeds, widths and effects mirror the real
// abilities, scaled to the arena. Difficulty and ramp multipliers live
// in difficulty.ts.

/** Champions the player can pick. */
export const PLAYER_CHAMPIONS: ChampionDef[] = [
  { id: 'Ezreal', name: 'Ezreal', color: 0xd9a441 },
  { id: 'Vayne', name: 'Vayne', color: 0x8e5ea2 },
  { id: 'Lucian', name: 'Lucian', color: 0x4a90d9 },
  { id: 'Kaisa', name: "Kai'Sa", color: 0x9b59b6 },
];

/** Champions that appear as casters. */
export const CASTER_CHAMPIONS: ChampionDef[] = [
  { id: 'Lux', name: 'Lux', color: 0xf5d76e },
  { id: 'Ezreal', name: 'Ezreal', color: 0xd9a441 },
  { id: 'Morgana', name: 'Morgana', color: 0x7d3c98 },
  { id: 'Blitzcrank', name: 'Blitzcrank', color: 0xe67e22 },
  { id: 'Thresh', name: 'Thresh', color: 0x27ae60 },
  { id: 'Xerath', name: 'Xerath', color: 0x3498db },
  { id: 'Brand', name: 'Brand', color: 0xe74c3c },
  { id: 'Ahri', name: 'Ahri', color: 0xec87bf },
];

export const ALL_CHAMPIONS: ChampionDef[] = [
  ...PLAYER_CHAMPIONS,
  ...CASTER_CHAMPIONS.filter((c) => !PLAYER_CHAMPIONS.some((p) => p.id === c.id)),
];

export function championById(id: string): ChampionDef {
  return ALL_CHAMPIONS.find((c) => c.id === id) ?? PLAYER_CHAMPIONS[0]!;
}

export const SKILLS: Partial<Record<ChampionId, SkillDef>> = {
  Lux: {
    id: 'LuxQ',
    championId: 'Lux',
    key: 'Q',
    name: 'Light Binding',
    display: 'Lux Q',
    kind: 'line',
    damage: 15,
    speed: 720,
    width: 70,
    windup: 0.35,
    range: 950,
    root: 0.9,
    color: 0xfff3c4,
    glowColor: 0xf5d76e,
    castPitch: 880,
  },
  Ezreal: {
    id: 'EzrealQ',
    championId: 'Ezreal',
    key: 'Q',
    name: 'Mystic Shot',
    display: 'Ezreal Q',
    kind: 'line',
    damage: 10,
    speed: 1050,
    width: 40,
    windup: 0.22,
    range: 1000,
    color: 0xffd24a,
    glowColor: 0xd9a441,
    castPitch: 1040,
  },
  Morgana: {
    id: 'MorganaQ',
    championId: 'Morgana',
    key: 'Q',
    name: 'Dark Binding',
    display: 'Morgana Q',
    kind: 'line',
    damage: 20,
    speed: 520,
    width: 95,
    windup: 0.4,
    range: 900,
    root: 1.3,
    color: 0xc39bd3,
    glowColor: 0x7d3c98,
    castPitch: 440,
  },
  Blitzcrank: {
    id: 'BlitzcrankQ',
    championId: 'Blitzcrank',
    key: 'Q',
    name: 'Rocket Grab',
    display: 'Blitzcrank Q',
    kind: 'line',
    damage: 20,
    speed: 1150,
    width: 36,
    windup: 0.3,
    range: 980,
    pull: true,
    color: 0xd7dde3,
    glowColor: 0xe67e22,
    castPitch: 300,
  },
  Thresh: {
    id: 'ThreshQ',
    championId: 'Thresh',
    key: 'Q',
    name: 'Death Sentence',
    display: 'Thresh Q',
    kind: 'line',
    damage: 20,
    speed: 950,
    width: 36,
    windup: 0.38,
    range: 950,
    drag: true,
    color: 0x9ff5d2,
    glowColor: 0x1abc9c,
    castPitch: 380,
  },
  Xerath: {
    id: 'XerathW',
    championId: 'Xerath',
    key: 'W',
    name: 'Eye of Destruction',
    display: 'Xerath W',
    kind: 'aoe',
    damage: 25,
    centerDamage: 35,
    speed: 0,
    width: 0,
    windup: 0,
    range: 0,
    radius: 95,
    delay: 0.75,
    color: 0xbfe6ff,
    glowColor: 0x3498db,
    castPitch: 700,
  },
  Brand: {
    id: 'BrandW',
    championId: 'Brand',
    key: 'W',
    name: 'Pillar of Flame',
    display: 'Brand W',
    kind: 'aoe',
    damage: 25,
    speed: 0,
    width: 0,
    windup: 0,
    range: 0,
    radius: 82,
    delay: 0.55,
    color: 0xffb36b,
    glowColor: 0xe74c3c,
    castPitch: 520,
  },
  Ahri: {
    id: 'AhriQ',
    championId: 'Ahri',
    key: 'Q',
    name: 'Orb of Deception',
    display: 'Ahri Q',
    kind: 'line',
    damage: 12,
    speed: 820,
    width: 54,
    windup: 0.28,
    range: 880,
    returns: true,
    pierce: true,
    color: 0xff9ad5,
    glowColor: 0x7ab8ff,
    castPitch: 980,
  },
};

export function skillFor(championId: ChampionId): SkillDef {
  const skill = SKILLS[championId] ?? SKILLS.Ezreal;
  if (!skill) throw new Error('SKILLS table is missing its fallback entry');
  return skill;
}
