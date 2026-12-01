import Phaser from 'phaser';
import {
  AMBU_MAX_HP,
  CASTER_CHAMPIONS,
  COMBO_DELAY_MS,
  DANGER_PING_LEAD_S,
  DIFFICULTIES,
  JUKE_MARGIN,
  ReactionSampler,
  SKILLS,
  ambushMaxCasters,
  ambushSpawnGapS,
  ambusherLifetimeS,
  castIntervalMs,
  casterSpawnPoints,
  classifyDodge,
  clampToArena,
  comboChance,
  damageFor,
  leadFactor,
  maxCasters,
  nextAmbientPing,
  pointSegmentDistance,
  regenHp,
  skillFor,
  speedMultiplier,
  tierAt,
  windupMs,
  type ChampionDef,
  type ChampionId,
  type DifficultyDef,
  type DifficultyId,
  type GameModeId,
  type PingKind,
  type SkillDef,
  type SpawnPoint,
} from '@jukelab/game-core';
import {
  ARENA,
  CASTER_LIFETIME,
  FLASH_COOLDOWN,
  FLASH_RANGE,
  HUD_RECTS,
  INVULN_SECONDS,
  MAX_HP,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SCORE_DODGE,
  SCORE_JUKE,
  SCORE_PER_SECOND,
  VIEW_H,
  VIEW_W,
} from '@/game/config';
import { store } from '@/game/store';
import { audio } from '@/game/audio/synth';

// All gameplay lives in this scene: movement, Flash, casters casting
// their signature skillshots, hit/juke detection, roots, pulls and
// drags. Skill data, difficulty math, collision rules, spawn logic
// and reaction sampling come from @jukelab/game-core; this scene is
// rendering and orchestration only. React renders every menu/HUD
// element around the canvas.

interface Windup {
  /** Seconds remaining / total, for progress visuals. */
  t: number;
  total: number;
  skill: SkillDef;
  dirX: number;
  dirY: number;
  /** Effective projectile speed, px/s (line skills). */
  speed: number;
  /** AoE target center (AoE skills). */
  aimX: number;
  aimY: number;
  reactionId: number;
  aoeGfx: Phaser.GameObjects.Graphics | null;
}

interface Caster {
  champ: ChampionDef;
  skill: SkillDef;
  spawnIndex: number;
  spawn: SpawnPoint;
  container: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Arc;
  castBarBg: Phaser.GameObjects.Rectangle;
  castBarFill: Phaser.GameObjects.Rectangle;
  spellBorder: Phaser.GameObjects.Rectangle;
  spellIcon: Phaser.GameObjects.Image;
  state: 'enter' | 'active' | 'leave';
  lifeT: number;
  castT: number;
  windup: Windup | null;
  telegraphBand: Phaser.GameObjects.Rectangle;
  telegraphLine: Phaser.GameObjects.Rectangle;
  /** Converging charge particles during wind-up; null between casts. */
  chargeEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null;
}

/** A chain drawn as a base line plus pooled link sprites. */
interface ChainVisual {
  gfx: Phaser.GameObjects.Graphics;
  links: Phaser.GameObjects.Image[];
}

interface Projectile {
  skill: SkillDef;
  caster: Caster;
  core: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  emitter: Phaser.GameObjects.Particles.ParticleEmitter;
  chain: ChainVisual | null;
  /** Base glow display size, for pulse animation. */
  glowSize: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  speed: number;
  anchorX: number;
  anchorY: number;
  minDist: number;
  hitDone: boolean;
  passHit: boolean;
  phase: 'out' | 'return';
  reactionId: number;
  traveled: number;
}

interface PullState {
  kind: 'pull' | 'drag';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  t: number;
  total: number;
  anchorX: number;
  anchorY: number;
  chain: ChainVisual;
  chainColor: number;
  linkColor: number;
  /** Drag tug pulses already fired (Thresh's two steps). */
  tug1: boolean;
  tug2: boolean;
}

const DEPTH = {
  map: 0,
  shimmer: 1,
  // Trails, charge particles and pings sit BELOW telegraphs so
  // effects can never hide a telegraph line or AoE circle.
  trail: 4,
  ping: 4,
  telegraph: 5,
  chain: 7,
  projectile: 8,
  impact: 9,
  caster: 10,
  player: 12,
  cage: 13,
  rootedText: 14,
  fx: 20,
  vignette: 24,
};

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(k: number): number {
  return 1 - Math.pow(1 - k, 3);
}

/** Deterministic RNG so the map decoration is stable across loads. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An ambush spawn announced by a danger ping, counting down to arrival. */
interface PendingSpawn {
  spawnIndex: number;
  champ: ChampionDef;
  t: number;
}

export class ArenaScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Container;
  private playerImg!: Phaser.GameObjects.Image;
  private targetRing!: Phaser.GameObjects.Arc;
  private shimmerGfx!: Phaser.GameObjects.Graphics;
  private cageGfx!: Phaser.GameObjects.Graphics;
  private rootedText!: Phaser.GameObjects.Text;
  private hitVignette!: Phaser.GameObjects.Rectangle;

  private mode: GameModeId = 'trainer';
  private diff: DifficultyDef = DIFFICULTIES.normal;
  private casters: Caster[] = [];
  private projectiles: Projectile[] = [];
  private floaters: Phaser.GameObjects.Text[] = [];
  /** Transient effect emitters, tracked so resets never leak them. */
  private fxEmitters = new Set<Phaser.GameObjects.Particles.ParticleEmitter>();
  /** Transient effect objects (lightning, ground glows) with tweens. */
  private fxObjects = new Set<Phaser.GameObjects.GameObject>();
  private spawnPoints: SpawnPoint[] = [];

  private hp = MAX_HP;
  private score = 0;
  private elapsedMs = 0;
  private tier = 0;
  private invulnT = 0;
  private flashCd = 0;
  private jukes = 0;
  private dodges = 0;
  private hits = 0;
  private hitsBySkill: Record<string, number> = {};

  // Ambush-only state (unused in Trainer).
  private damageBySkill: Record<string, number> = {};
  private sinceDamageT = 0;
  private ambushSpawnT = 0;
  private pendingSpawn: PendingSpawn | null = null;
  private pingT = 0;
  private pingBurst: { remaining: number; index: number; t: number } | null = null;
  private pings: Phaser.GameObjects.Container[] = [];

  private moveTarget: { x: number; y: number } | null = null;
  private velX = 0;
  private velY = 0;
  private lastDirX = 1;
  private lastDirY = 0;

  private rootT = 0;
  private rootKind: 'lux' | 'morgana' | null = null;
  private pull: PullState | null = null;

  private comboT: number | null = null;
  private comboFrom: Caster | null = null;

  private sampler = new ReactionSampler();

  constructor() {
    super('Arena');
  }

  create(): void {
    this.drawMap();
    this.shimmerGfx = this.add.graphics().setDepth(DEPTH.shimmer);
    this.add
      .image(VIEW_W / 2, VIEW_H / 2, 'vignette')
      .setDepth(DEPTH.vignette)
      .setScrollFactor(0);
    // Ambush hit flash: a red wash whose alpha scales with damage.
    this.hitVignette = this.add
      .rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, 0xff2038, 1)
      .setAlpha(0)
      .setDepth(DEPTH.vignette + 1)
      .setScrollFactor(0);

    this.targetRing = this.add
      .circle(0, 0, 9, 0x000000, 0)
      .setStrokeStyle(2, 0x37e08b, 0.9)
      .setDepth(DEPTH.fx)
      .setVisible(false);

    this.cageGfx = this.add.graphics().setDepth(DEPTH.cage);
    this.rootedText = this.add
      .text(0, 0, 'ROOTED', {
        fontFamily: 'Cinzel, serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#f5d76e',
        stroke: '#0a1428',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.rootedText)
      .setVisible(false);

    this.playerImg = this.add.image(0, 0, `champ-${store.championId}`).setDisplaySize(52, 52);
    const ring = this.add.circle(0, 0, 27, 0x000000, 0).setStrokeStyle(3, 0x0ac8b9, 1);
    // The token stays hidden in the menu so nothing renders behind the
    // React menu panel; beginRun shows it.
    this.player = this.add
      .container(VIEW_W / 2, VIEW_H / 2, [this.playerImg, ring])
      .setDepth(DEPTH.player)
      .setVisible(false);

    this.spawnPoints = casterSpawnPoints(ARENA, HUD_RECTS);
    this.setupInput();

    store.registerController({
      start: (championId, difficulty, mode) => this.beginRun(championId, difficulty, mode),
      pause: () => this.setPaused(true),
      resume: () => this.setPaused(false),
      quitToMenu: () => this.toMenu(),
    });
  }

  // ---- Map (Summoner's-Rift-inspired mid lane, all vector-drawn) ----

  private drawMap(): void {
    const g = this.add.graphics().setDepth(DEPTH.map);
    const rng = mulberry32(1337);
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    const SQ = Math.SQRT1_2;
    // Lane runs bottom-left -> top-right; river crosses it top-left ->
    // bottom-right.
    const laneDir = { x: SQ, y: -SQ };
    const lanePerp = { x: SQ, y: SQ };
    const riverDir = { x: SQ, y: SQ };
    const riverPerp = { x: SQ, y: -SQ };

    const band = (
      dir: { x: number; y: number },
      perp: { x: number; y: number },
      halfW: number,
      len: number,
    ) => [
      { x: cx + dir.x * len + perp.x * halfW, y: cy + dir.y * len + perp.y * halfW },
      { x: cx + dir.x * len - perp.x * halfW, y: cy + dir.y * len - perp.y * halfW },
      { x: cx - dir.x * len - perp.x * halfW, y: cy - dir.y * len - perp.y * halfW },
      { x: cx - dir.x * len + perp.x * halfW, y: cy - dir.y * len + perp.y * halfW },
    ];
    const along = (
      dir: { x: number; y: number },
      perp: { x: number; y: number },
      s: number,
      off: number,
    ) => ({ x: cx + dir.x * s + perp.x * off, y: cy + dir.y * s + perp.y * off });

    // Jungle floor with soft tonal patches.
    g.fillStyle(0x0e2018, 1);
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let i = 0; i < 30; i++) {
      g.fillStyle(rng() > 0.5 ? 0x16301f : 0x0a1810, 0.35 + rng() * 0.3);
      g.fillEllipse(rng() * VIEW_W, rng() * VIEW_H, 90 + rng() * 190, 60 + rng() * 120);
    }

    // Faint jungle paths.
    const path = (pts: { x: number; y: number }[]) => {
      g.lineStyle(15, 0x232b1e, 0.5);
      g.strokePoints(pts, false);
      g.lineStyle(7, 0x2e3826, 0.45);
      g.strokePoints(pts, false);
    };
    path([
      { x: cx - 60, y: cy + 130 },
      { x: cx - 250, y: cy + 200 },
      { x: 170, y: 580 },
    ]);
    path([
      { x: cx + 60, y: cy - 130 },
      { x: cx + 250, y: cy - 200 },
      { x: VIEW_W - 170, y: 140 },
    ]);

    // Stone lane.
    const laneHalf = 98;
    g.fillStyle(0x4c4a44, 1);
    g.fillPoints(band(laneDir, lanePerp, laneHalf, 920), true);
    // Paver seams: cross lines plus two longitudinal joints.
    g.lineStyle(2, 0x3a3833, 0.5);
    for (let s = -880; s <= 880; s += 48) {
      const a = along(laneDir, lanePerp, s, laneHalf);
      const b = along(laneDir, lanePerp, s, -laneHalf);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
    g.lineStyle(2, 0x3a3833, 0.35);
    for (const off of [-49, 0, 49]) {
      const a = along(laneDir, lanePerp, -920, off);
      const b = along(laneDir, lanePerp, 920, off);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
    // Lane edge trim.
    g.lineStyle(3, 0x6b675c, 0.85);
    for (const off of [laneHalf, -laneHalf]) {
      const a = along(laneDir, lanePerp, -920, off);
      const b = along(laneDir, lanePerp, 920, off);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
    // Stone speckle.
    for (let i = 0; i < 46; i++) {
      const p = along(laneDir, lanePerp, (rng() - 0.5) * 1500, (rng() - 0.5) * laneHalf * 1.8);
      g.fillStyle(0xffffff, 0.04 + rng() * 0.04);
      g.fillRect(p.x, p.y, 3 + rng() * 5, 2 + rng() * 3);
    }

    // River: muddy banks, then water bands.
    g.fillStyle(0x2c3a2a, 1);
    g.fillPoints(band(riverDir, riverPerp, 76, 920), true);
    g.fillStyle(0x155263, 1);
    g.fillPoints(band(riverDir, riverPerp, 62, 920), true);
    g.fillStyle(0x1a6376, 0.85);
    g.fillPoints(band(riverDir, riverPerp, 40, 920), true);
    g.lineStyle(2, 0x3d5a3a, 0.8);
    for (const off of [76, -76]) {
      const a = along(riverDir, riverPerp, -920, off);
      const b = along(riverDir, riverPerp, 920, off);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }

    // Brush patches along the river banks plus scattered jungle grass.
    const tuft = (x: number, y: number, scale: number) => {
      g.lineStyle(2, 0x2f8f57, 0.85);
      for (let i = 0; i < 5; i++) {
        const lean = (i - 2) * 2.4 * scale;
        g.lineBetween(x, y, x + lean, y - (10 + rng() * 7) * scale);
      }
    };
    const brushPatch = (x: number, y: number) => {
      g.fillStyle(0x1d4a2e, 0.35);
      g.fillEllipse(x, y, 96, 42);
      for (let i = 0; i < 16; i++) {
        tuft(x + (rng() - 0.5) * 84, y + (rng() - 0.5) * 30, 1);
      }
    };
    for (const s of [-430, -310, -190, 190, 310, 430]) {
      for (const side of [1, -1]) {
        const p = along(riverDir, riverPerp, s, side * 112);
        brushPatch(p.x, p.y);
      }
    }
    for (let i = 0; i < 34; i++) {
      const x = rng() * VIEW_W;
      const y = rng() * VIEW_H;
      // Keep scattered grass off the lane and out of the river.
      const laneDist = Math.abs((x - cx) * lanePerp.x + (y - cy) * lanePerp.y);
      const riverDist = Math.abs((x - cx) * riverPerp.x + (y - cy) * riverPerp.y);
      if (laneDist > 112 && riverDist > 90) tuft(x, y, 0.8);
    }

    // Broken turrets guarding both lane ends.
    const turret = (x: number, y: number) => {
      g.fillStyle(0x3d4149, 0.95);
      g.fillPoints(
        [
          { x: x - 26, y: y + 18 },
          { x: x + 26, y: y + 18 },
          { x: x + 17, y: y - 16 },
          { x: x - 17, y: y - 16 },
        ],
        true,
      );
      g.lineStyle(2, 0x22252c, 0.9);
      g.strokePoints(
        [
          { x: x - 26, y: y + 18 },
          { x: x + 26, y: y + 18 },
          { x: x + 17, y: y - 16 },
          { x: x - 17, y: y - 16 },
        ],
        true,
      );
      g.fillStyle(0x454a54, 0.95);
      g.fillPoints(
        [
          { x: x - 17, y: y - 16 },
          { x: x - 10, y: y - 27 },
          { x: x - 3, y: y - 19 },
          { x: x + 4, y: y - 30 },
          { x: x + 11, y: y - 20 },
          { x: x + 17, y: y - 16 },
        ],
        true,
      );
      g.fillStyle(0x9c7c46, 0.85);
      g.fillPoints(
        [
          { x, y: y - 12 },
          { x: x + 6, y: y - 5 },
          { x, y: y + 2 },
          { x: x - 6, y: y - 5 },
        ],
        true,
      );
      g.fillStyle(0x2c2f36, 0.9);
      g.fillRect(x - 34, y + 14, 9, 5);
      g.fillRect(x + 27, y + 16, 7, 4);
      g.fillRect(x + 8, y + 20, 6, 4);
    };
    const t1 = along(laneDir, lanePerp, -400, 0);
    const t2 = along(laneDir, lanePerp, 400, 0);
    turret(t1.x, t1.y);
    turret(t2.x, t2.y);

    // Crossing ring, margin shading and the arena border.
    g.lineStyle(2, 0xc8aa6e, 0.14);
    g.strokeCircle(cx, cy, 62);
    g.fillStyle(0x050b18, 0.35);
    g.fillRect(0, 0, VIEW_W, ARENA.y);
    g.fillRect(0, ARENA.y + ARENA.h, VIEW_W, VIEW_H - ARENA.y - ARENA.h);
    g.fillRect(0, ARENA.y, ARENA.x, ARENA.h);
    g.fillRect(ARENA.x + ARENA.w, ARENA.y, VIEW_W - ARENA.x - ARENA.w, ARENA.h);
    g.lineStyle(2, 0x2b4a8f, 0.9);
    g.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  }

  private redrawShimmer(timeMs: number): void {
    const g = this.shimmerGfx;
    g.clear();
    const SQ = Math.SQRT1_2;
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    g.lineStyle(2, 0x8fd8ea, 0.15);
    for (const off of [-42, -15, 15, 42]) {
      const pts: { x: number; y: number }[] = [];
      for (let s = -760; s <= 760; s += 47) {
        const wobble = Math.sin(timeMs * 0.0011 + s * 0.016 + off * 0.7) * 4;
        pts.push({
          x: cx + SQ * s + SQ * (off + wobble),
          y: cy + SQ * s - SQ * (off + wobble),
        });
      }
      g.strokePoints(pts, false);
    }
  }

  private setupInput(): void {
    this.input.mouse?.disableContextMenu();
    this.input.keyboard?.addCapture(Phaser.Input.Keyboard.KeyCodes.SPACE);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      audio.unlock();
      if (store.phase !== 'playing') return;
      if (p.button === 0 || p.button === 2) {
        this.setMoveTarget(p.worldX, p.worldY, true);
      }
    });

    const kb = this.input.keyboard;
    if (!kb) return;
    kb.addKey(Phaser.Input.Keyboard.KeyCodes.F).on('down', () => this.tryFlash());
    kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE).on('down', () => {
      if (store.phase === 'playing') this.moveTarget = null;
    });
    kb.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', () => store.togglePause());
    kb.addKey(Phaser.Input.Keyboard.KeyCodes.M).on('down', () => store.toggleMute());
  }

  // ---- Run lifecycle ----

  private beginRun(championId: ChampionId, difficulty: DifficultyId, mode: GameModeId): void {
    this.tweens.killAll();
    this.clearEntities();
    this.diff = DIFFICULTIES[difficulty];
    this.mode = mode;

    this.hp = mode === 'ambush' ? AMBU_MAX_HP : MAX_HP;
    this.score = 0;
    this.elapsedMs = 0;
    this.tier = 0;
    this.invulnT = 0;
    this.flashCd = 0;
    this.jukes = 0;
    this.dodges = 0;
    this.hits = 0;
    this.hitsBySkill = {};
    this.damageBySkill = {};
    this.sinceDamageT = 0;
    this.pendingSpawn = null;
    this.pingBurst = null;
    // First danger ping lands ~1.2s in; first ambient ping a bit later.
    this.ambushSpawnT = 1.2;
    this.pingT = 4 + Math.random() * 4;
    this.moveTarget = null;
    this.velX = 0;
    this.velY = 0;
    this.rootT = 0;
    this.rootKind = null;
    this.comboT = null;
    this.comboFrom = null;
    this.sampler.reset();

    this.playerImg.setTexture(`champ-${championId}`);
    this.player
      .setPosition(VIEW_W / 2, VIEW_H / 2)
      .setAlpha(1)
      .setVisible(true);
    // Trainer starts with its tier casters; Ambush starts empty and
    // lets the director send the first ambusher in.
    if (mode === 'trainer') this.maintainCasters();
    this.syncHud();
  }

  private toMenu(): void {
    this.tweens.killAll();
    this.clearEntities();
    this.moveTarget = null;
    this.player
      .setPosition(VIEW_W / 2, VIEW_H / 2)
      .setAlpha(1)
      .setVisible(false);
  }

  private setPaused(paused: boolean): void {
    if (paused) {
      this.tweens.pauseAll();
      this.projectiles.forEach((p) => p.emitter.pause());
      this.casters.forEach((c) => c.chargeEmitter?.pause());
      this.fxEmitters.forEach((e) => e.pause());
    } else {
      this.tweens.resumeAll();
      this.projectiles.forEach((p) => p.emitter.resume());
      this.casters.forEach((c) => c.chargeEmitter?.resume());
      this.fxEmitters.forEach((e) => e.resume());
    }
  }

  private clearEntities(): void {
    for (const c of this.casters) {
      c.windup?.aoeGfx?.destroy();
      this.destroyCharge(c);
      c.container.destroy();
      c.telegraphBand.destroy();
      c.telegraphLine.destroy();
    }
    this.casters = [];
    for (const p of this.projectiles) this.destroyProjectileVisuals(p);
    this.projectiles = [];
    for (const f of this.floaters) f.destroy();
    this.floaters = [];
    for (const p of this.pings) p.destroy();
    this.pings = [];
    this.pendingSpawn = null;
    this.pingBurst = null;
    this.hitVignette?.setAlpha(0);
    for (const e of [...this.fxEmitters]) this.destroyFxEmitter(e);
    for (const o of [...this.fxObjects]) this.destroyFxObject(o);
    if (this.pull) {
      this.destroyChain(this.pull.chain);
      this.pull = null;
    }
    this.rootT = 0;
    this.rootKind = null;
    this.cageGfx?.clear();
    this.rootedText?.setVisible(false);
    this.targetRing.setVisible(false);
  }

  private destroyProjectileVisuals(p: Projectile): void {
    p.emitter.stopFollow();
    p.emitter.stop();
    if (p.chain) this.destroyChain(p.chain);
    p.core.destroy();
    p.glow.destroy();
    // Let the trail fade out, then destroy; tracked so a reset in the
    // meantime cannot leak or double-destroy it.
    this.fxEmitters.add(p.emitter);
    this.time.delayedCall(400, () => this.destroyFxEmitter(p.emitter));
  }

  // ---- Transient FX bookkeeping ----

  private destroyFxEmitter(e: Phaser.GameObjects.Particles.ParticleEmitter): void {
    this.fxEmitters.delete(e);
    if (e.active) e.destroy();
  }

  private destroyFxObject(o: Phaser.GameObjects.GameObject): void {
    this.fxObjects.delete(o);
    if (o.active) o.destroy();
  }

  /**
   * One-shot particle burst that destroys itself after its particles
   * die. Capped counts keep the arena readable and the frame cheap.
   */
  private burstFx(
    texture: string,
    x: number,
    y: number,
    count: number,
    config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig,
    depth: number = DEPTH.impact,
  ): void {
    const emitter = this.add.particles(x, y, texture, { ...config, emitting: false });
    emitter.setDepth(depth);
    this.fxEmitters.add(emitter);
    emitter.explode(count, x, y);
    const lifespan = typeof config.lifespan === 'number' ? config.lifespan : 600;
    this.time.delayedCall(lifespan + 120, () => this.destroyFxEmitter(emitter));
  }

  /** Expanding ring pulse (grab flash, drag tugs, Ahri turn-around). */
  private ringPulse(x: number, y: number, color: number, maxRadius: number, duration = 320): void {
    const ring = this.add
      .circle(x, y, 6, 0x000000, 0)
      .setStrokeStyle(3, color, 0.9)
      .setDepth(DEPTH.impact);
    this.fxObjects.add(ring);
    this.tweens.add({
      targets: ring,
      scaleX: maxRadius / 6,
      scaleY: maxRadius / 6,
      alpha: 0,
      duration,
      ease: 'Cubic.easeOut',
      onComplete: () => this.destroyFxObject(ring),
    });
  }

  /** Soft ground glow that fades out (AoE detonations). */
  private groundGlow(x: number, y: number, tint: number, size: number, duration = 650): void {
    const glow = this.add
      .image(x, y, 'glow')
      .setTint(tint)
      .setAlpha(0.55)
      .setDisplaySize(size, size)
      .setDepth(DEPTH.trail);
    this.fxObjects.add(glow);
    this.tweens.add({
      targets: glow,
      alpha: 0,
      scaleX: glow.scaleX * 1.25,
      scaleY: glow.scaleY * 1.25,
      duration,
      ease: 'Cubic.easeOut',
      onComplete: () => this.destroyFxObject(glow),
    });
  }

  // ---- Chains (Blitzcrank / Thresh) ----

  private makeChain(): ChainVisual {
    return { gfx: this.add.graphics().setDepth(DEPTH.chain), links: [] };
  }

  private destroyChain(chain: ChainVisual): void {
    chain.gfx.destroy();
    for (const link of chain.links) link.destroy();
    chain.links = [];
  }

  private drawChain(
    chain: ChainVisual,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: number,
    linkColor: number,
  ): void {
    const gfx = chain.gfx;
    gfx.clear();
    gfx.lineStyle(3, color, 0.85);
    gfx.lineBetween(x1, y1, x2, y2);
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const spacing = 15;
    const needed = Math.max(0, Math.floor(dist / spacing) - 1);
    while (chain.links.length < needed) {
      const link = this.add.image(0, 0, 'chainlink').setDisplaySize(17, 10).setDepth(DEPTH.chain);
      chain.links.push(link);
    }
    chain.links.forEach((link, i) => {
      if (i >= needed) {
        link.setVisible(false);
        return;
      }
      const t = ((i + 1) * spacing) / dist;
      link
        .setPosition(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
        // Alternate links twist 90 degrees, like a real chain.
        .setRotation(angle + (i % 2 === 0 ? 0 : Math.PI / 2))
        .setTint(linkColor)
        .setVisible(true);
    });
  }

  // ---- Main loop ----

  override update(time: number, delta: number): void {
    this.redrawShimmer(time);
    if (store.phase !== 'playing') return;
    const dt = Math.min(delta / 1000, 0.05);
    this.elapsedMs += dt * 1000;
    this.score += SCORE_PER_SECOND * dt;

    const newTier = tierAt(this.elapsedMs);
    if (newTier !== this.tier) {
      this.tier = newTier;
      // The tier still paces casts in Ambush, but caster population
      // there belongs to the ambush director, not the ramp.
      if (this.mode === 'trainer') this.maintainCasters();
    }

    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.flashCd > 0) this.flashCd = Math.max(0, this.flashCd - dt);

    this.updatePlayer(dt);
    if (this.mode === 'trainer') this.updateCombo(dt);
    else this.updateAmbush(dt);
    this.updateCasters(dt);
    this.updateProjectiles(dt);
    this.syncHud();
  }

  private updatePlayer(dt: number): void {
    const prevX = this.player.x;
    const prevY = this.player.y;

    if (this.pull) {
      this.updatePull(dt);
    } else if (this.rootT > 0) {
      this.rootT -= dt;
      this.velX = 0;
      this.velY = 0;
    } else {
      const pointer = this.input.activePointer;
      if (pointer.rightButtonDown()) {
        this.setMoveTarget(pointer.worldX, pointer.worldY, false);
      }
      if (this.moveTarget) {
        const dx = this.moveTarget.x - this.player.x;
        const dy = this.moveTarget.y - this.player.y;
        const dist = Math.hypot(dx, dy);
        const step = PLAYER_SPEED * dt;
        if (dist <= step || dist < 1) {
          this.player.setPosition(this.moveTarget.x, this.moveTarget.y);
          this.moveTarget = null;
        } else {
          this.lastDirX = dx / dist;
          this.lastDirY = dy / dist;
          this.player.setPosition(
            this.player.x + this.lastDirX * step,
            this.player.y + this.lastDirY * step,
          );
        }
      }
      const clamped = clampToArena(this.player.x, this.player.y, ARENA, PLAYER_RADIUS);
      this.player.setPosition(clamped.x, clamped.y);
      if (dt > 0) {
        this.velX = (this.player.x - prevX) / dt;
        this.velY = (this.player.y - prevY) / dt;
      }
    }

    if (this.moveTarget && !this.pull && this.rootT <= 0) {
      this.targetRing.setPosition(this.moveTarget.x, this.moveTarget.y).setVisible(true);
    } else {
      this.targetRing.setVisible(false);
    }

    this.drawCage();

    // Blink while invulnerable so the grace window reads clearly.
    if (this.invulnT > 0) {
      this.player.setAlpha(Math.floor(this.elapsedMs / 70) % 2 === 0 ? 0.45 : 0.95);
    } else {
      this.player.setAlpha(1);
    }
  }

  private setMoveTarget(x: number, y: number, isNewInput: boolean): void {
    // Rooted or dragged players cannot act; the input is ignored
    // entirely, including for the reaction stat.
    if (this.rootT > 0 || this.pull) return;
    this.moveTarget = clampToArena(x, y, ARENA, PLAYER_RADIUS);
    if (isNewInput) {
      this.sampler.onInput(this.elapsedMs);
      const ripple = this.add
        .circle(this.moveTarget.x, this.moveTarget.y, 6, 0x000000, 0)
        .setStrokeStyle(2, 0x37e08b, 0.9)
        .setDepth(DEPTH.fx);
      this.tweens.add({
        targets: ripple,
        scale: 3.4,
        alpha: 0,
        duration: 350,
        ease: 'Cubic.easeOut',
        onComplete: () => ripple.destroy(),
      });
    }
  }

  private tryFlash(): void {
    // Ambush has no Flash: F is inert, dodging is movement-only.
    if (this.mode === 'ambush') return;
    if (store.phase !== 'playing' || this.flashCd > 0 || this.rootT > 0 || this.pull) return;
    const pointer = this.input.activePointer;
    let dx = pointer.worldX - this.player.x;
    let dy = pointer.worldY - this.player.y;
    let dist = Math.hypot(dx, dy);
    if (dist < 1) {
      dx = this.lastDirX;
      dy = this.lastDirY;
      dist = 1;
    }
    const jump = Math.min(FLASH_RANGE, dist);
    const fromX = this.player.x;
    const fromY = this.player.y;
    const dest = clampToArena(
      fromX + (dx / dist) * jump,
      fromY + (dy / dist) * jump,
      ARENA,
      PLAYER_RADIUS,
    );
    this.player.setPosition(dest.x, dest.y);
    this.flashCd = FLASH_COOLDOWN;
    // A teleport is not movement; zero velocity so the next cast's
    // lead prediction is not thrown off by the jump.
    this.velX = 0;
    this.velY = 0;
    this.sampler.onInput(this.elapsedMs);
    audio.flash();
    this.burst(fromX, fromY, 0xf0e6d2);
    this.burst(this.player.x, this.player.y, 0xf0e6d2);
    this.syncHud();
  }

  private burst(x: number, y: number, tint: number): void {
    this.burstFx('spark', x, y, 14, {
      speed: { min: 40, max: 160 },
      lifespan: 320,
      scale: { start: 0.7, end: 0 },
      tint,
      blendMode: 'ADD',
    });
  }

  // ---- Roots, pulls, drags ----

  private drawCage(): void {
    const g = this.cageGfx;
    g.clear();
    if (this.rootT <= 0 || !this.rootKind) {
      this.rootedText.setVisible(false);
      return;
    }
    const x = this.player.x;
    const y = this.player.y;
    const shimmer = 0.75 + 0.25 * Math.sin(this.elapsedMs * 0.02);
    if (this.rootKind === 'lux') {
      // Golden light cage: vertical bars capped by glowing rings.
      g.lineStyle(3, 0xf5d76e, 0.95 * shimmer);
      for (let i = -2; i <= 2; i++) {
        g.lineBetween(x + i * 11, y - 26, x + i * 11, y + 26);
      }
      g.lineStyle(2, 0xfff3c4, 0.9);
      g.strokeEllipse(x, y - 26, 58, 16);
      g.strokeEllipse(x, y + 26, 58, 16);
      g.lineStyle(2, 0xfff3c4, 0.55);
      g.strokeEllipse(x, y, 62, 66);
    } else {
      // Morgana's dark chains: a slowly turning ring of links with
      // crossed chains over the player.
      g.lineStyle(3, 0x7d3c98, 0.95);
      g.lineBetween(x - 24, y - 24, x + 24, y + 24);
      g.lineBetween(x + 24, y - 24, x - 24, y + 24);
      const turn = this.elapsedMs * 0.0022;
      g.lineStyle(2, 0xc39bd3, 0.95 * shimmer);
      for (let i = 0; i < 10; i++) {
        const a = turn + (i / 10) * Math.PI * 2;
        g.strokeCircle(x + Math.cos(a) * 31, y + Math.sin(a) * 31, 4.5);
      }
      g.lineStyle(2, 0x9b59b6, 0.7);
      g.strokeCircle(x, y, 31);
    }
    this.rootedText
      .setPosition(x, y - 46)
      .setColor(this.rootKind === 'lux' ? '#f5d76e' : '#c39bd3')
      .setVisible(true);
  }

  private startPull(kind: 'pull' | 'drag', caster: Caster): void {
    const anchorX = caster.container.x;
    const anchorY = caster.container.y;
    const px = this.player.x;
    const py = this.player.y;
    let to: { x: number; y: number };
    if (kind === 'pull') {
      const dx = px - anchorX;
      const dy = py - anchorY;
      const len = Math.max(1, Math.hypot(dx, dy));
      to = clampToArena(anchorX + (dx / len) * 46, anchorY + (dy / len) * 46, ARENA, PLAYER_RADIUS);
    } else {
      to = clampToArena(
        px + (anchorX - px) * 0.55,
        py + (anchorY - py) * 0.55,
        ARENA,
        PLAYER_RADIUS,
      );
    }
    this.rootT = 0;
    this.rootKind = null;
    this.moveTarget = null;
    this.velX = 0;
    this.velY = 0;
    this.pull = {
      kind,
      fromX: px,
      fromY: py,
      toX: to.x,
      toY: to.y,
      t: 0,
      total: kind === 'pull' ? 0.35 : 0.6,
      anchorX,
      anchorY,
      chain: this.makeChain(),
      chainColor: kind === 'pull' ? 0xb8c4cc : 0x63e6be,
      linkColor: kind === 'pull' ? 0x8fa3ad : 0x2f9e77,
      tug1: false,
      tug2: false,
    };
    this.drawChain(
      this.pull.chain,
      anchorX,
      anchorY,
      px,
      py,
      this.pull.chainColor,
      this.pull.linkColor,
    );
  }

  private updatePull(dt: number): void {
    const pull = this.pull;
    if (!pull) return;
    pull.t += dt;
    const k = clamp(pull.t / pull.total, 0, 1);
    let eased: number;
    if (pull.kind === 'pull') {
      eased = easeOutCubic(k);
    } else if (k < 0.42) {
      // Drag in two steps with a brief hold between them.
      eased = 0.62 * easeOutCubic(k / 0.42);
    } else if (k < 0.55) {
      eased = 0.62;
    } else {
      eased = 0.62 + 0.38 * easeOutCubic((k - 0.55) / 0.45);
    }
    this.player.setPosition(
      pull.fromX + (pull.toX - pull.fromX) * eased,
      pull.fromY + (pull.toY - pull.fromY) * eased,
    );
    this.velX = 0;
    this.velY = 0;
    // Thresh's drag tugs twice: pulse the chain at each step change.
    if (pull.kind === 'drag') {
      if (!pull.tug1 && k >= 0.42) {
        pull.tug1 = true;
        this.dragTug();
      } else if (!pull.tug2 && k >= 0.55) {
        pull.tug2 = true;
        this.dragTug();
      }
    }
    this.drawChain(
      pull.chain,
      pull.anchorX,
      pull.anchorY,
      this.player.x,
      this.player.y,
      pull.chainColor,
      pull.linkColor,
    );
    if (k >= 1) {
      this.destroyChain(pull.chain);
      this.pull = null;
    }
  }

  private dragTug(): void {
    audio.tug();
    this.ringPulse(this.player.x, this.player.y, 0x63e6be, 44, 260);
    this.burstFx('spark', this.player.x, this.player.y, 8, {
      speed: { min: 30, max: 110 },
      lifespan: 260,
      scale: { start: 0.45, end: 0 },
      tint: [0x63e6be, 0x9ff5d2],
      blendMode: 'ADD',
    });
  }

  // ---- Casters ----

  private maintainCasters(): void {
    const want = maxCasters(this.diff, this.tier);
    while (this.casters.length < want) {
      if (!this.spawnCaster()) break;
    }
  }

  /** Trainer spawn: a random free point and a random unused champion. */
  private spawnCaster(): boolean {
    const usedSpawns = new Set(this.casters.map((c) => c.spawnIndex));
    const free = this.spawnPoints
      .map((spawn, index) => ({ spawn, index }))
      .filter((s) => !usedSpawns.has(s.index));
    if (free.length === 0) return false;
    const { index } = free[Math.floor(Math.random() * free.length)]!;

    const usedChamps = new Set(this.casters.map((c) => c.champ.id));
    const pool = CASTER_CHAMPIONS.filter((c) => !usedChamps.has(c.id));
    const champPool = pool.length > 0 ? pool : CASTER_CHAMPIONS;
    const champ = champPool[Math.floor(Math.random() * champPool.length)]!;
    this.spawnCasterAt(index, champ, CASTER_LIFETIME + rand(-3, 3));
    return true;
  }

  /** Spawn a specific champion at a specific point for a set lifetime. */
  private spawnCasterAt(spawnIndex: number, champ: ChampionDef, lifetimeS: number): void {
    const spawn = this.spawnPoints[spawnIndex]!;
    const index = spawnIndex;
    const skill = skillFor(champ.id);

    const glow = this.add.circle(0, 0, 34, skill.color, 0);
    const img = this.add.image(0, 0, `champ-${champ.id}`).setDisplaySize(52, 52);
    const ring = this.add.circle(0, 0, 27, 0x000000, 0).setStrokeStyle(3, 0xe84057, 1);
    const label = this.add
      .text(0, 36, champ.name, {
        fontFamily: 'Inter, sans-serif',
        fontSize: '13px',
        color: '#ffb3b3',
        stroke: '#0a1428',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0);
    const castBarBg = this.add
      .rectangle(0, -44, 46, 7, 0x0a1428, 0.85)
      .setStrokeStyle(1, 0xc8aa6e, 0.4)
      .setVisible(false);
    const castBarFill = this.add
      .rectangle(-22, -44, 44, 5, 0xff5b6e, 1)
      .setOrigin(0, 0.5)
      .setVisible(false);
    const spellBorder = this.add
      .rectangle(0, -68, 27, 27, 0x0a1428, 0.9)
      .setStrokeStyle(1, 0xc8aa6e, 0.6)
      .setVisible(false);
    const spellIcon = this.add
      .image(0, -68, `spell-${champ.id}`)
      .setDisplaySize(23, 23)
      .setVisible(false);

    const container = this.add
      .container(spawn.fromX, spawn.fromY, [
        glow,
        img,
        ring,
        label,
        castBarBg,
        castBarFill,
        spellBorder,
        spellIcon,
      ])
      .setDepth(DEPTH.caster);

    const band = this.add
      .rectangle(0, 0, 1100, 40, 0xe84057, 0.08)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.telegraph)
      .setVisible(false);
    const line = this.add
      .rectangle(0, 0, 1100, 4, 0xff5b6e, 0.4)
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.telegraph)
      .setVisible(false);

    const caster: Caster = {
      champ,
      skill,
      spawnIndex: index,
      spawn,
      container,
      img,
      glow,
      castBarBg,
      castBarFill,
      spellBorder,
      spellIcon,
      state: 'enter',
      lifeT: lifetimeS,
      castT: rand(0.8, 1.6),
      windup: null,
      telegraphBand: band,
      telegraphLine: line,
      chargeEmitter: null,
    };
    this.casters.push(caster);

    this.tweens.add({
      targets: container,
      x: spawn.x,
      y: spawn.y,
      duration: 450,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (caster.state === 'enter') caster.state = 'active';
      },
    });
  }

  private resetCastVisuals(caster: Caster): void {
    caster.telegraphBand.setVisible(false);
    caster.telegraphLine.setVisible(false);
    caster.castBarBg.setVisible(false);
    caster.castBarFill.setVisible(false);
    caster.spellBorder.setVisible(false);
    caster.spellIcon.setVisible(false);
    caster.glow.setAlpha(0);
    caster.img.setScale(1);
    this.destroyCharge(caster);
  }

  private destroyCharge(caster: Caster): void {
    if (!caster.chargeEmitter) return;
    const emitter = caster.chargeEmitter;
    caster.chargeEmitter = null;
    emitter.stop();
    this.fxEmitters.add(emitter);
    this.time.delayedCall(300, () => this.destroyFxEmitter(emitter));
  }

  /**
   * Charge particles converge into the caster during wind-up, in the
   * skill's color. They render below the telegraph layer so the cast
   * indicator always stays readable.
   */
  private startCharge(caster: Caster): void {
    const skill = caster.skill;
    const cx = caster.container.x;
    const cy = caster.container.y;
    const texture = skill.id === 'MorganaQ' ? 'smoke' : skill.id === 'AhriQ' ? 'heart' : 'spark';
    const emitter = this.add.particles(cx, cy, texture, {
      emitZone: new Phaser.GameObjects.Particles.Zones.RandomZone({
        getRandomPoint: (point) => {
          const a = Math.random() * Math.PI * 2;
          const r = 52 * Math.sqrt(Math.random());
          point.x = Math.cos(a) * r;
          point.y = Math.sin(a) * r;
        },
      }),
      moveToX: { onEmit: () => cx },
      moveToY: { onEmit: () => cy },
      lifespan: { min: 180, max: 320 },
      quantity: 1,
      frequency: 26,
      maxParticles: 42,
      scale: { start: 0.5, end: 0.05 },
      alpha: { start: 0.85, end: 0.2 },
      tint: [skill.glowColor, skill.color],
      blendMode: skill.id === 'MorganaQ' ? 'NORMAL' : 'ADD',
    });
    emitter.setDepth(DEPTH.trail);
    caster.chargeEmitter = emitter;
  }

  private hasLiveProjectile(caster: Caster): boolean {
    return this.projectiles.some((p) => p.caster === caster);
  }

  private updateCasters(dt: number): void {
    for (const caster of [...this.casters]) {
      if (caster.state !== 'active') continue;

      caster.lifeT -= dt;
      // Rotate out only between casts, and never while one of this
      // caster's projectiles (or its chain) is still in flight.
      if (caster.lifeT <= 0 && !caster.windup && !this.hasLiveProjectile(caster)) {
        this.startLeave(caster);
        continue;
      }

      if (caster.windup) {
        const w = caster.windup;
        w.t -= dt;
        const progress = clamp(1 - Math.max(0, w.t) / w.total, 0, 1);
        caster.castBarFill.setScale(progress, 1);
        caster.glow.setAlpha(0.12 + 0.3 * progress);
        caster.img.setScale(1 + 0.07 * Math.sin(progress * Math.PI));
        if (w.skill.kind === 'aoe') {
          this.drawAoeTelegraph(w, progress);
        } else {
          caster.telegraphBand.setAlpha(0.05 + 0.11 * progress);
          caster.telegraphLine.setAlpha(0.35 + 0.6 * progress);
        }
        if (w.t <= 0) {
          if (w.skill.kind === 'aoe') this.blastAoe(caster);
          else this.fire(caster);
        }
      } else {
        caster.castT -= dt;
        if (caster.castT <= 0) this.startCast(caster, false);
      }
    }
  }

  private startLeave(caster: Caster): void {
    caster.state = 'leave';
    if (caster.windup) {
      this.sampler.drop(caster.windup.reactionId);
      caster.windup.aoeGfx?.destroy();
      caster.windup = null;
    }
    this.resetCastVisuals(caster);
    this.tweens.add({
      targets: caster.container,
      x: caster.spawn.fromX,
      y: caster.spawn.fromY,
      duration: 450,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        caster.container.destroy();
        caster.telegraphBand.destroy();
        caster.telegraphLine.destroy();
        this.casters = this.casters.filter((c) => c !== caster);
        // Trainer refills its tier slots immediately; Ambush waits
        // for the director's next scheduled spawn.
        if (store.phase === 'playing' && this.mode === 'trainer') this.maintainCasters();
      },
    });
  }

  private castIntervalSeconds(): number {
    return (castIntervalMs(this.diff, this.tier) / 1000) * rand(0.8, 1.2);
  }

  private startCast(caster: Caster, isCombo: boolean): void {
    const skill = caster.skill;
    const cx = caster.container.x;
    const cy = caster.container.y;
    const reactionId = this.sampler.onTelegraphStart(this.elapsedMs);

    caster.castBarBg.setVisible(true);
    caster.castBarFill.setScale(0, 1).setVisible(true);
    caster.spellBorder.setVisible(true);
    caster.spellIcon.setVisible(true);
    caster.glow.setFillStyle(skill.color, 1).setAlpha(0.12);
    audio.castSkill(skill.id, skill.castPitch);
    this.startCharge(caster);

    if (skill.kind === 'aoe') {
      const delayMs = windupMs(skill.delay ?? 0.6, this.diff, this.tier);
      const aim = clampToArena(
        this.player.x + this.velX * leadFactor(this.diff) * (delayMs / 1000),
        this.player.y + this.velY * leadFactor(this.diff) * (delayMs / 1000),
        ARENA,
        10,
      );
      const windup: Windup = {
        t: delayMs / 1000,
        total: delayMs / 1000,
        skill,
        dirX: 0,
        dirY: 0,
        speed: 0,
        aimX: aim.x,
        aimY: aim.y,
        reactionId,
        aoeGfx: this.add.graphics().setDepth(DEPTH.telegraph),
      };
      caster.windup = windup;
      this.drawAoeTelegraph(windup, 0);
    } else {
      const speed = skill.speed * speedMultiplier(this.diff, this.tier);
      const wMs = windupMs(skill.windup, this.diff, this.tier);
      // Aim at the player plus a lead based on current velocity, so
      // running in a straight line is not a free dodge.
      const dist = Math.hypot(this.player.x - cx, this.player.y - cy);
      const travel = dist / speed;
      const aimX = this.player.x + this.velX * leadFactor(this.diff) * travel;
      const aimY = this.player.y + this.velY * leadFactor(this.diff) * travel;
      const adx = aimX - cx;
      const ady = aimY - cy;
      const alen = Math.max(1, Math.hypot(adx, ady));

      caster.windup = {
        t: wMs / 1000,
        total: wMs / 1000,
        skill,
        dirX: adx / alen,
        dirY: ady / alen,
        speed,
        aimX,
        aimY,
        reactionId,
        aoeGfx: null,
      };

      const angle = Math.atan2(ady, adx);
      caster.telegraphBand
        .setPosition(cx, cy)
        .setRotation(angle)
        .setSize(skill.range, skill.width)
        .setVisible(true);
      caster.telegraphLine
        .setPosition(cx, cy)
        .setRotation(angle)
        .setSize(skill.range, 4)
        .setVisible(true);
    }

    // From tier 3, a cast can combo into a second cast from another
    // caster aimed at wherever the player is when it starts. Combos
    // are a Trainer ramp feature; Ambush pressure comes from spawns.
    if (this.mode === 'trainer' && !isCombo && Math.random() < comboChance(this.tier)) {
      this.comboT = COMBO_DELAY_MS;
      this.comboFrom = caster;
    }
  }

  private updateCombo(dt: number): void {
    if (this.comboT === null) return;
    this.comboT -= dt * 1000;
    if (this.comboT > 0) return;
    this.comboT = null;
    const from = this.comboFrom;
    this.comboFrom = null;
    const candidates = this.casters.filter((c) => c !== from && c.state === 'active' && !c.windup);
    if (candidates.length > 0) {
      this.startCast(candidates[Math.floor(Math.random() * candidates.length)]!, true);
    }
  }

  // ---- Ambush mode: director, pings, damage feedback ----

  /**
   * Ambush director: schedules ambushers at random spawn points with
   * random champions, announces each with a danger ping one second
   * before arrival, ticks health regen, and fires ambient pings.
   * Spawn pressure and concurrency come from game-core's ambush math.
   */
  private updateAmbush(dt: number): void {
    const elapsedS = this.elapsedMs / 1000;

    this.sinceDamageT += dt;
    this.hp = regenHp(this.hp, this.sinceDamageT, dt);

    if (this.pendingSpawn) {
      this.pendingSpawn.t -= dt;
      if (this.pendingSpawn.t <= 0) {
        const { spawnIndex, champ } = this.pendingSpawn;
        this.pendingSpawn = null;
        this.spawnCasterAt(spawnIndex, champ, ambusherLifetimeS(Math.random));
        this.ambushSpawnT = ambushSpawnGapS(elapsedS, this.diff.id, Math.random);
      }
    } else {
      this.ambushSpawnT -= dt;
      if (this.ambushSpawnT <= 0) {
        if (this.casters.length < ambushMaxCasters(elapsedS, this.diff.id)) {
          this.scheduleAmbushSpawn();
        } else {
          this.ambushSpawnT = 0.5; // at the concurrency cap; re-check soon
        }
      }
    }

    // Ambient pings: a burst fires its extra pings 120ms apart.
    if (this.pingBurst) {
      this.pingBurst.t -= dt;
      if (this.pingBurst.t <= 0) {
        this.pingBurst.index++;
        this.pingBurst.remaining--;
        this.fireAmbientPing('missing', this.pingBurst.index);
        if (this.pingBurst.remaining <= 0) this.pingBurst = null;
        else this.pingBurst.t = 0.12;
      }
    } else {
      this.pingT -= dt;
      if (this.pingT <= 0) {
        const plan = nextAmbientPing(Math.random);
        this.fireAmbientPing(plan.kind, 0);
        if (plan.burst > 0) {
          this.pingBurst = { remaining: plan.burst, index: 0, t: 0.12 };
        }
        this.pingT = plan.delayS;
      }
    }
  }

  /** Pick the next ambusher and announce it with a danger ping. */
  private scheduleAmbushSpawn(): void {
    const usedSpawns = new Set(this.casters.map((c) => c.spawnIndex));
    const free = this.spawnPoints
      .map((spawn, index) => ({ spawn, index }))
      .filter((s) => !usedSpawns.has(s.index));
    if (free.length === 0) {
      this.ambushSpawnT = 0.5;
      return;
    }
    const pick = free[Math.floor(Math.random() * free.length)]!;
    const usedChamps = new Set(this.casters.map((c) => c.champ.id));
    const pool = CASTER_CHAMPIONS.filter((c) => !usedChamps.has(c.id));
    const champ = pool[Math.floor(Math.random() * pool.length)]!;

    // The danger ping marks the arrival point DANGER_PING_LEAD_S
    // before the ambusher slides in — the one ping that means
    // something. The countdown runs in updateAmbush.
    this.firePing('danger', pick.spawn.x, pick.spawn.y, 0);
    this.pendingSpawn = { spawnIndex: pick.index, champ, t: DANGER_PING_LEAD_S };
  }

  /** Fire an ambient ping at a random spot near the player. */
  private fireAmbientPing(kind: PingKind, burstIndex: number): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = rand(90, 230);
    const pos = clampToArena(
      this.player.x + Math.cos(angle) * dist,
      this.player.y + Math.sin(angle) * dist,
      ARENA,
      30,
    );
    this.firePing(kind, pos.x, pos.y, burstIndex);
  }

  /**
   * Render one ping: a badge icon with two expanding ring pulses.
   * Pings live at DEPTH.ping, below the telegraph layer, with thin
   * rings — they can distract, but they can never hide a telegraph.
   */
  private firePing(kind: PingKind, x: number, y: number, burstIndex: number): void {
    audio.ping(kind, burstIndex);
    const colors: Record<PingKind, number> = {
      missing: 0xffd24a,
      danger: 0xff5b6e,
      onmyway: 0x4a90d9,
      assist: 0x2ecc71,
      retreat: 0xff9f43,
    };
    const color = colors[kind];
    const parts: Phaser.GameObjects.GameObject[] = [];

    const badge = this.add
      .circle(0, 0, 15, 0x0a1428, 0.85)
      .setStrokeStyle(2.5, color, 1);
    parts.push(badge);

    const glyph = (text: string, size: number, hex: string) =>
      this.add
        .text(0, 0, text, {
          fontFamily: 'Cinzel, serif',
          fontSize: `${size}px`,
          fontStyle: 'bold',
          color: hex,
        })
        .setOrigin(0.5);
    const gfx = this.add.graphics();
    parts.push(gfx);
    switch (kind) {
      case 'missing':
        parts.push(glyph('?', 20, '#ffd24a'));
        break;
      case 'danger':
        parts.push(glyph('!', 20, '#ff5b6e'));
        break;
      case 'retreat':
        gfx.lineStyle(2, color, 1);
        gfx.strokeTriangle(0, -10, -9, 7, 9, 7);
        parts.push(glyph('!', 13, '#ff9f43').setY(2));
        break;
      case 'onmyway': {
        // Chevron arrow aimed at the arena center, LoL-style.
        const aim = Math.atan2(VIEW_H / 2 - y, VIEW_W / 2 - x);
        gfx.fillStyle(color, 1);
        gfx.fillPoints(
          [
            { x: 9, y: 0 },
            { x: -7, y: -8 },
            { x: -2, y: 0 },
            { x: -7, y: 8 },
          ],
          true,
        );
        gfx.setRotation(aim);
        break;
      }
      case 'assist':
        gfx.lineStyle(2, 0xf0e6d2, 1);
        gfx.lineBetween(-3, 8, -3, -9);
        gfx.fillStyle(color, 1);
        gfx.fillTriangle(-3, -9, 8, -5, -3, -1);
        break;
    }

    const container = this.add.container(x, y, parts).setDepth(DEPTH.ping).setScale(0.6);
    this.pings.push(container);
    this.tweens.add({ targets: container, scale: 1, duration: 130, ease: 'Back.easeOut' });

    // Two ring pulses expanding outward, the second trailing the first.
    for (const [delay, maxR, dur] of [
      [0, 46, 700],
      [150, 70, 1000],
    ] as const) {
      const ring = this.add
        .circle(0, 0, 8, 0x000000, 0)
        .setStrokeStyle(2, color, 0.85);
      container.add(ring);
      this.tweens.add({
        targets: ring,
        scaleX: maxR / 8,
        scaleY: maxR / 8,
        alpha: 0,
        delay,
        duration: dur,
        ease: 'Cubic.easeOut',
        onComplete: () => ring.destroy(),
      });
    }

    // Hold, then fade out and clean up (~2.5s total).
    this.tweens.add({
      targets: container,
      alpha: 0,
      delay: 1600,
      duration: 900,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        container.destroy();
        this.pings = this.pings.filter((p) => p !== container);
      },
    });
  }

  /** Floating red damage number at the player (Ambush hits). */
  private floatDamage(dmg: number, center: boolean): void {
    const t = this.add
      .text(this.player.x + rand(-14, 14), this.player.y - 40, `-${dmg}`, {
        fontFamily: 'Cinzel, serif',
        fontSize: center ? '26px' : '20px',
        fontStyle: 'bold',
        color: center ? '#ffd24a' : '#ff5b6e',
        stroke: '#0a1428',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.fx);
    this.floaters.push(t);
    this.tweens.add({
      targets: t,
      y: t.y - 44,
      alpha: 0,
      duration: 720,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        t.destroy();
        this.floaters = this.floaters.filter((f) => f !== t);
      },
    });
  }

  /** Red vignette flash whose intensity scales with the damage taken. */
  private hitFlash(dmg: number): void {
    this.tweens.killTweensOf(this.hitVignette);
    this.hitVignette.setAlpha(0.12 + (dmg / 40) * 0.45);
    this.tweens.add({
      targets: this.hitVignette,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.easeOut',
    });
  }

  private drawAoeTelegraph(w: Windup, progress: number): void {
    const gfx = w.aoeGfx;
    if (!gfx) return;
    const radius = w.skill.radius ?? 80;
    gfx.clear();
    gfx.fillStyle(w.skill.glowColor, 0.16);
    gfx.fillCircle(w.aimX, w.aimY, radius * progress);
    gfx.lineStyle(2, 0xff5b6e, 0.85);
    gfx.strokeCircle(w.aimX, w.aimY, radius);
    gfx.lineStyle(2, 0xffd9de, 0.9);
    gfx.strokeCircle(w.aimX, w.aimY, radius * progress);
  }

  private fire(caster: Caster): void {
    const w = caster.windup;
    if (!w) return;
    caster.windup = null;
    this.resetCastVisuals(caster);
    caster.castT = this.castIntervalSeconds();

    const skill = w.skill;
    const x = caster.container.x + w.dirX * 32;
    const y = caster.container.y + w.dirY * 32;
    const angle = Math.atan2(w.dirY, w.dirX);
    const visuals = this.spawnProjectileVisuals(skill, x, y, angle);

    this.projectiles.push({
      skill,
      caster,
      core: visuals.core,
      glow: visuals.glow,
      emitter: visuals.emitter,
      chain: visuals.chain,
      glowSize: visuals.glowSize,
      x,
      y,
      prevX: x,
      prevY: y,
      vx: w.dirX * w.speed,
      vy: w.dirY * w.speed,
      speed: w.speed,
      anchorX: caster.container.x,
      anchorY: caster.container.y,
      minDist: Number.POSITIVE_INFINITY,
      hitDone: false,
      passHit: false,
      phase: 'out',
      reactionId: w.reactionId,
      traveled: 0,
    });
    audio.whooshSkill(skill.id);
  }

  private spawnProjectileVisuals(
    skill: SkillDef,
    x: number,
    y: number,
    angle: number,
  ): {
    core: Phaser.GameObjects.Image;
    glow: Phaser.GameObjects.Image;
    emitter: Phaser.GameObjects.Particles.ParticleEmitter;
    chain: ChainVisual | null;
    glowSize: number;
  } {
    const isFist = skill.id === 'BlitzcrankQ';
    const isHook = skill.id === 'ThreshQ';
    const isBolt = skill.id === 'EzrealQ';

    const glowSize = skill.width * (isBolt ? 1.6 : 2.3);
    const glow = this.add
      .image(x, y, 'glow')
      .setTint(skill.glowColor)
      .setAlpha(0.55)
      .setDisplaySize(isBolt ? skill.width * 2.0 : glowSize, glowSize)
      .setDepth(DEPTH.projectile);

    let core: Phaser.GameObjects.Image;
    if (isFist || isHook) {
      core = this.add
        .image(x, y, isFist ? 'fist' : 'hook')
        .setDisplaySize(46, 46)
        .setRotation(angle)
        .setDepth(DEPTH.projectile);
    } else if (isBolt) {
      core = this.add
        .image(x, y, 'core')
        .setTint(skill.color)
        .setDisplaySize(skill.width * 2.0, skill.width * 0.55)
        .setRotation(angle)
        .setDepth(DEPTH.projectile);
    } else {
      const size = skill.width * (skill.id === 'MorganaQ' ? 0.95 : 0.9);
      core = this.add
        .image(x, y, 'core')
        .setTint(skill.color)
        .setDisplaySize(size, size)
        .setDepth(DEPTH.projectile);
    }

    const style = this.trailStyle(skill, false);
    const emitter = this.add.particles(x, y, style.texture, style.config);
    emitter.setDepth(DEPTH.trail);
    emitter.startFollow(core);

    const chain = skill.pull || skill.drag ? this.makeChain() : null;

    return { core, glow, emitter, chain, glowSize };
  }

  /**
   * Per-skill trail look. All trails render below the telegraph layer
   * and are particle-capped, so they never hide a cast indicator.
   */
  private trailStyle(
    skill: SkillDef,
    returning: boolean,
  ): { texture: string; config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig } {
    switch (skill.id) {
      case 'LuxQ':
        // Golden light motes drifting off the orb.
        return {
          texture: 'spark',
          config: {
            speed: { min: 8, max: 45 },
            lifespan: 520,
            quantity: 1,
            frequency: 10,
            maxParticles: 56,
            scale: { start: 0.85, end: 0 },
            alpha: { start: 0.95, end: 0 },
            tint: [0xfff3c4, 0xf5d76e],
            blendMode: 'ADD',
          },
        };
      case 'MorganaQ':
        // Dark smoke that grows and curls upward; normal blending so
        // it reads as shadow, not light. Dense and opaque enough to
        // read as a trail, still below the telegraph layer.
        return {
          texture: 'smoke',
          config: {
            speed: { min: 4, max: 18 },
            lifespan: 760,
            quantity: 1,
            frequency: 20,
            maxParticles: 44,
            scale: { start: 0.95, end: 2.0 },
            alpha: { start: 0.7, end: 0 },
            tint: [0x5e2b97, 0x8e44ad, 0xbb8fce],
            gravityY: -24,
            blendMode: 'NORMAL',
          },
        };
      case 'EzrealQ':
        // Fast golden sparkles shedding off the bolt.
        return {
          texture: 'sparkle',
          config: {
            speed: { min: 5, max: 40 },
            lifespan: 210,
            quantity: 1,
            frequency: 12,
            maxParticles: 40,
            scale: { start: 0.5, end: 0 },
            alpha: { start: 0.9, end: 0 },
            rotate: { min: 0, max: 360 },
            tint: [0xffd24a, 0xfff3c4],
            blendMode: 'ADD',
          },
        };
      case 'AhriQ':
        // Pink hearts; the return pass burns brighter and denser.
        return {
          texture: 'heart',
          config: {
            speed: { min: 5, max: 30 },
            lifespan: returning ? 540 : 460,
            quantity: 1,
            frequency: returning ? 10 : 16,
            maxParticles: returning ? 60 : 44,
            scale: { start: returning ? 1.05 : 0.85, end: 0.15 },
            alpha: { start: 1.0, end: 0 },
            rotate: { min: -30, max: 30 },
            tint: returning ? [0xffffff, 0xffc2e2, 0xff9ad5] : [0xff9ad5, 0xff6fb5],
            blendMode: 'ADD',
          },
        };
      case 'BlitzcrankQ':
        return {
          texture: 'spark',
          config: {
            speed: { min: 10, max: 50 },
            lifespan: 200,
            quantity: 1,
            frequency: 20,
            maxParticles: 28,
            scale: { start: 0.3, end: 0 },
            alpha: { start: 0.8, end: 0 },
            tint: skill.glowColor,
            blendMode: 'ADD',
          },
        };
      case 'ThreshQ':
        // Spectral wisps trailing the hook.
        return {
          texture: 'spark',
          config: {
            speed: { min: 5, max: 28 },
            lifespan: 380,
            quantity: 1,
            frequency: 22,
            maxParticles: 36,
            scale: { start: 0.5, end: 0 },
            alpha: { start: 0.75, end: 0 },
            tint: [0x63e6be, 0x9ff5d2],
            blendMode: 'ADD',
          },
        };
      default:
        return {
          texture: 'spark',
          config: {
            speed: { min: 5, max: 40 },
            lifespan: 300,
            quantity: 1,
            frequency: 22,
            maxParticles: 36,
            scale: { start: 0.5, end: 0 },
            alpha: { start: 0.8, end: 0 },
            tint: skill.glowColor,
            blendMode: 'ADD',
          },
        };
    }
  }

  private blastAoe(caster: Caster): void {
    const w = caster.windup;
    if (!w) return;
    caster.windup = null;
    this.resetCastVisuals(caster);
    caster.castT = this.castIntervalSeconds();
    this.sampler.drop(w.reactionId);

    const skill = w.skill;
    const radius = skill.radius ?? 80;
    const dist = Math.hypot(this.player.x - w.aimX, this.player.y - w.aimY);

    if (dist < radius + PLAYER_RADIUS) {
      if (this.invulnT <= 0) this.applyHit(skill, caster, dist);
    } else if (dist < radius + PLAYER_RADIUS + JUKE_MARGIN) {
      this.jukes++;
      this.score += SCORE_JUKE;
      audio.juke();
      this.floatText(`JUKE! +${SCORE_JUKE}`, '#0ac8b9');
    } else {
      this.dodges++;
      this.score += SCORE_DODGE;
    }

    // Blast visuals: expanding ring plus skill-flavored particles.
    const ring = this.add.graphics().setDepth(DEPTH.fx);
    const ringState = { r: radius * 0.3, a: 0.9 };
    this.tweens.add({
      targets: ringState,
      r: radius * 1.12,
      a: 0,
      duration: 260,
      ease: 'Cubic.easeOut',
      onUpdate: () => {
        ring.clear();
        ring.lineStyle(4, skill.color, ringState.a);
        ring.strokeCircle(w.aimX, w.aimY, ringState.r);
      },
      onComplete: () => ring.destroy(),
    });
    if (skill.id === 'BrandW') {
      this.brandPillar(w.aimX, w.aimY, radius);
      audio.fireBlast();
    } else {
      this.xerathBolt(w.aimX, w.aimY, radius);
      audio.zap();
    }
    this.cameras.main.shake(70, 0.002);
    w.aoeGfx?.destroy();
  }

  /** Brand W: a pillar of rising flames with embers and ground glow. */
  private brandPillar(x: number, y: number, radius: number): void {
    this.groundGlow(x, y, 0xe67e22, radius * 2.6, 750);
    const flames = this.add.particles(x, y + radius * 0.35, 'flame', {
      emitZone: new Phaser.GameObjects.Particles.Zones.RandomZone({
        getRandomPoint: (point) => {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random());
          point.x = Math.cos(a) * r * radius * 0.75;
          point.y = Math.sin(a) * r * 7;
        },
      }),
      angle: { min: 258, max: 282 },
      speed: { min: 130, max: 270 },
      lifespan: { min: 500, max: 850 },
      quantity: 2,
      frequency: 14,
      maxParticles: 70,
      scale: { start: 0.95, end: 0.08 },
      alpha: { start: 0.95, end: 0 },
      tint: [0xffe08a, 0xff9f43, 0xe74c3c, 0xc0392b],
      gravityY: -170,
      blendMode: 'ADD',
    });
    flames.setDepth(DEPTH.impact);
    this.fxEmitters.add(flames);
    this.time.delayedCall(430, () => flames.stop());
    this.time.delayedCall(1400, () => this.destroyFxEmitter(flames));
    // Ember sparks kicked outward from the base.
    this.burstFx('dot', x, y, 18, {
      angle: { min: 200, max: 340 },
      speed: { min: 90, max: 280 },
      lifespan: 550,
      scale: { start: 0.9, end: 0 },
      tint: [0xffd24a, 0xff9f43, 0xe74c3c],
      gravityY: 260,
      blendMode: 'ADD',
    });
  }

  /** Xerath W: a jagged lightning column with electric sparks. */
  private xerathBolt(x: number, y: number, radius: number): void {
    this.groundGlow(x, y, 0x3498db, radius * 2.6, 950);
    const bolt = this.add.graphics().setDepth(DEPTH.impact);
    this.fxObjects.add(bolt);
    const topY = Math.max(6, y - 270);
    const drawBolt = (alpha: number) => {
      bolt.clear();
      const segments = 9;
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        pts.push({
          x: x + (i === 0 || i === segments ? 0 : rand(-16, 16) * (1 - t * 0.5)),
          y: topY + (y - topY) * t,
        });
      }
      // Outer glow pass, then a bright core; brighter near the ground.
      bolt.lineStyle(7, 0x3498db, 0.35 * alpha);
      bolt.strokePoints(pts, false);
      bolt.lineStyle(3, 0xbfe6ff, 0.95 * alpha);
      bolt.strokePoints(pts, false);
      bolt.lineStyle(1.5, 0xffffff, alpha);
      bolt.strokePoints(pts.slice(4), false);
      // Two side branches off the main column.
      for (const from of [3, 6]) {
        const base = pts[from]!;
        const dir = from === 3 ? -1 : 1;
        bolt.lineStyle(2, 0xbfe6ff, 0.7 * alpha);
        bolt.lineBetween(base.x, base.y, base.x + dir * rand(24, 44), base.y + rand(20, 38));
      }
      // Ground flash core.
      bolt.fillStyle(0xffffff, 0.85 * alpha);
      bolt.fillEllipse(x, y, radius * 0.9, radius * 0.34);
      bolt.fillStyle(0xbfe6ff, 0.4 * alpha);
      bolt.fillEllipse(x, y, radius * 1.5, radius * 0.55);
    };
    const state = { a: 1 };
    drawBolt(1);
    // Ease-in keeps the column bright through the first ~150ms, then
    // drops it; total visible strike is ~340ms.
    this.tweens.add({
      targets: state,
      a: 0,
      duration: 340,
      ease: 'Quad.easeIn',
      onUpdate: () => drawBolt(state.a * rand(0.75, 1)),
      onComplete: () => this.destroyFxObject(bolt),
    });
    this.burstFx('sparkle', x, y, 16, {
      speed: { min: 60, max: 240 },
      lifespan: 420,
      scale: { start: 0.55, end: 0 },
      rotate: { min: 0, max: 360 },
      tint: [0xbfe6ff, 0xffffff, 0x3498db],
      blendMode: 'ADD',
    });
    this.burstFx('dot', x, y, 14, {
      angle: { min: 230, max: 310 },
      speed: { min: 120, max: 300 },
      lifespan: 480,
      scale: { start: 0.8, end: 0 },
      tint: [0xbfe6ff, 0xffffff],
      gravityY: 200,
      blendMode: 'ADD',
    });
  }

  // ---- Projectiles, hits, jukes ----

  private updateProjectiles(dt: number): void {
    for (const p of [...this.projectiles]) {
      p.prevX = p.x;
      p.prevY = p.y;

      if (p.skill.returns && p.phase === 'return') {
        // The orb homes back to its caster.
        const dx = p.caster.container.x - p.x;
        const dy = p.caster.container.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 36 || p.traveled > p.skill.range * 2.4) {
          this.finishProjectile(p);
          this.removeProjectile(p);
          continue;
        }
        p.vx = (dx / dist) * p.speed;
        p.vy = (dy / dist) * p.speed;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.traveled += p.speed * dt;
      p.core.setPosition(p.x, p.y);
      p.glow.setPosition(p.x, p.y);
      // Orb glows breathe; the bolt flickers.
      const pulse = 1 + 0.13 * Math.sin(this.elapsedMs * 0.02 + p.traveled * 0.02);
      const gw = p.skill.id === 'EzrealQ' ? p.glowSize * 1.25 : p.glowSize;
      p.glow.setDisplaySize(gw * pulse, p.glowSize * pulse);
      if (p.skill.id === 'EzrealQ') {
        p.core.setAlpha(0.85 + 0.15 * Math.sin(this.elapsedMs * 0.09));
      }
      if (p.chain) {
        const isPull = p.skill.pull === true;
        this.drawChain(
          p.chain,
          p.anchorX,
          p.anchorY,
          p.x,
          p.y,
          isPull ? 0xb8c4cc : 0x63e6be,
          isPull ? 0x8fa3ad : 0x2f9e77,
        );
      }

      // Closest approach of the swept segment to the player center
      // drives both hit detection and the juke near-miss check.
      const d = pointSegmentDistance(this.player.x, this.player.y, p.prevX, p.prevY, p.x, p.y);
      if (d < p.minDist) p.minDist = d;

      if (
        !p.passHit &&
        this.invulnT <= 0 &&
        classifyDodge(d, PLAYER_RADIUS, p.skill.width / 2) === 'hit'
      ) {
        p.passHit = true;
        p.hitDone = true;
        this.applyHit(p.skill, p.caster);
        if (p.skill.pull || p.skill.drag || !p.skill.pierce) {
          this.removeProjectile(p);
          continue;
        }
        // Piercing orbs (Ahri Q) keep flying and may hit on the way back.
      }

      if (p.phase === 'out' && p.traveled >= p.skill.range) {
        if (p.skill.returns) {
          p.phase = 'return';
          p.passHit = false;
          this.startAhriReturn(p);
        } else {
          this.finishProjectile(p);
          this.removeProjectile(p);
        }
      }
    }
  }

  /** Ahri's orb turns back brighter, with a pulse at the turn point. */
  private startAhriReturn(p: Projectile): void {
    audio.ahriReturn();
    this.ringPulse(p.x, p.y, 0xff9ad5, 52, 340);
    this.burstFx('heart', p.x, p.y, 10, {
      speed: { min: 30, max: 120 },
      lifespan: 420,
      scale: { start: 0.55, end: 0 },
      rotate: { min: -40, max: 40 },
      tint: [0xffffff, 0xffc2e2, 0xff9ad5],
      blendMode: 'ADD',
    });
    p.core.setTint(0xfff0f8);
    p.glow.setTint(0xff9ad5).setAlpha(0.75);
    // Swap in the denser, brighter return trail.
    p.emitter.stopFollow();
    p.emitter.stop();
    this.fxEmitters.add(p.emitter);
    this.time.delayedCall(400, () => this.destroyFxEmitter(p.emitter));
    const style = this.trailStyle(p.skill, true);
    p.emitter = this.add.particles(p.x, p.y, style.texture, style.config);
    p.emitter.setDepth(DEPTH.trail);
    p.emitter.startFollow(p.core);
    if (store.phase === 'paused') p.emitter.pause();
  }

  /** Small dissipating burst where a projectile ends or connects. */
  private endBurst(p: Projectile): void {
    const skill = p.skill;
    switch (skill.id) {
      case 'LuxQ':
        this.burstFx('sparkle', p.x, p.y, 12, {
          speed: { min: 40, max: 150 },
          lifespan: 340,
          scale: { start: 0.55, end: 0 },
          rotate: { min: 0, max: 360 },
          tint: [0xfff3c4, 0xf5d76e],
          blendMode: 'ADD',
        });
        break;
      case 'EzrealQ':
        this.burstFx('sparkle', p.x, p.y, 10, {
          speed: { min: 50, max: 180 },
          lifespan: 260,
          scale: { start: 0.5, end: 0 },
          rotate: { min: 0, max: 360 },
          tint: [0xffd24a, 0xfff3c4],
          blendMode: 'ADD',
        });
        break;
      case 'MorganaQ':
        this.burstFx('smoke', p.x, p.y, 10, {
          speed: { min: 20, max: 80 },
          lifespan: 520,
          scale: { start: 0.8, end: 1.6 },
          alpha: { start: 0.55, end: 0 },
          tint: [0x4a235a, 0x7d3c98],
          gravityY: -20,
          blendMode: 'NORMAL',
        });
        break;
      case 'AhriQ':
        this.burstFx('heart', p.x, p.y, 8, {
          speed: { min: 30, max: 110 },
          lifespan: 380,
          scale: { start: 0.5, end: 0 },
          rotate: { min: -40, max: 40 },
          tint: [0xff9ad5, 0xffc2e2],
          blendMode: 'ADD',
        });
        break;
      default:
        this.burst(p.x, p.y, skill.glowColor);
    }
  }

  private removeProjectile(p: Projectile): void {
    // gameOver() sweeps all projectiles mid-loop; guard against a
    // second removal of the same projectile.
    if (!this.projectiles.includes(p)) return;
    this.sampler.drop(p.reactionId);
    this.endBurst(p);
    this.destroyProjectileVisuals(p);
    this.projectiles = this.projectiles.filter((q) => q !== p);
  }

  private finishProjectile(p: Projectile): void {
    if (p.hitDone) return;
    const cls = classifyDodge(p.minDist, PLAYER_RADIUS, p.skill.width / 2);
    if (cls === 'juke') {
      this.jukes++;
      this.score += SCORE_JUKE;
      audio.juke();
      this.floatText(`JUKE! +${SCORE_JUKE}`, '#0ac8b9');
    } else if (cls === 'clean') {
      this.dodges++;
      this.score += SCORE_DODGE;
    }
    // 'hit' here means invulnerability absorbed the connection: no credit.
  }

  private applyHit(skill: SkillDef, caster: Caster, centerDist?: number): void {
    this.hits++;
    this.hitsBySkill[skill.display] = (this.hitsBySkill[skill.display] ?? 0) + 1;
    this.invulnT = INVULN_SECONDS;
    audio.hit();
    this.cameras.main.flash(120, 170, 30, 40);
    this.cameras.main.shake(120, 0.004);
    this.impactBurst(skill);
    if (this.mode === 'ambush') {
      const dmg = damageFor(skill, centerDist);
      this.hp -= dmg;
      this.sinceDamageT = 0;
      this.damageBySkill[skill.display] = (this.damageBySkill[skill.display] ?? 0) + dmg;
      this.floatDamage(dmg, skill.centerDamage !== undefined && dmg === skill.centerDamage);
      this.hitFlash(dmg);
    } else {
      this.hp--;
    }
    this.syncHud();
    if (this.hp <= 0) {
      this.gameOver();
      return;
    }
    if (skill.root) {
      this.rootT = skill.root;
      this.rootKind = skill.championId === 'Lux' ? 'lux' : 'morgana';
      this.moveTarget = null;
      this.velX = 0;
      this.velY = 0;
      audio.rootChime(this.rootKind);
    } else if (skill.pull) {
      audio.clank();
      audio.pull();
      this.ringPulse(this.player.x, this.player.y, 0xd7dde3, 50, 300);
      this.startPull('pull', caster);
    } else if (skill.drag) {
      audio.clank();
      audio.pull();
      this.ringPulse(this.player.x, this.player.y, 0x63e6be, 50, 300);
      this.startPull('drag', caster);
    }
  }

  /** Impact burst in the skill's own colors at the player. */
  private impactBurst(skill: SkillDef): void {
    const x = this.player.x;
    const y = this.player.y;
    switch (skill.id) {
      case 'LuxQ':
        this.burstFx('sparkle', x, y, 16, {
          speed: { min: 50, max: 190 },
          lifespan: 380,
          scale: { start: 0.6, end: 0 },
          rotate: { min: 0, max: 360 },
          tint: [0xfff3c4, 0xf5d76e],
          blendMode: 'ADD',
        });
        this.ringPulse(x, y, 0xf5d76e, 56, 340);
        break;
      case 'MorganaQ':
        this.burstFx('smoke', x, y, 12, {
          speed: { min: 30, max: 110 },
          lifespan: 560,
          scale: { start: 0.9, end: 1.7 },
          alpha: { start: 0.6, end: 0 },
          tint: [0x4a235a, 0x7d3c98, 0xc39bd3],
          gravityY: -20,
          blendMode: 'NORMAL',
        });
        this.ringPulse(x, y, 0x9b59b6, 56, 340);
        break;
      case 'BlitzcrankQ':
        // Metallic flash as the fist connects.
        this.burstFx('sparkle', x, y, 14, {
          speed: { min: 60, max: 220 },
          lifespan: 280,
          scale: { start: 0.55, end: 0 },
          rotate: { min: 0, max: 360 },
          tint: [0xffffff, 0xd7dde3, 0xe67e22],
          blendMode: 'ADD',
        });
        break;
      case 'ThreshQ':
        this.burstFx('spark', x, y, 14, {
          speed: { min: 50, max: 180 },
          lifespan: 340,
          scale: { start: 0.55, end: 0 },
          tint: [0x63e6be, 0x9ff5d2],
          blendMode: 'ADD',
        });
        break;
      case 'AhriQ':
        this.burstFx('heart', x, y, 12, {
          speed: { min: 40, max: 150 },
          lifespan: 420,
          scale: { start: 0.55, end: 0 },
          rotate: { min: -40, max: 40 },
          tint: [0xff9ad5, 0xffc2e2],
          blendMode: 'ADD',
        });
        break;
      case 'XerathW':
      case 'BrandW':
        // The detonation itself carries the visuals.
        this.burst(x, y, skill.color);
        break;
      default:
        this.burst(x, y, skill.color);
    }
  }

  private floatText(text: string, color: string): void {
    const t = this.add
      .text(this.player.x, this.player.y - 42, text, {
        fontFamily: 'Cinzel, serif',
        fontSize: '20px',
        fontStyle: 'bold',
        color,
        stroke: '#0a1428',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.fx);
    this.floaters.push(t);
    this.tweens.add({
      targets: t,
      y: t.y - 46,
      alpha: 0,
      duration: 750,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        t.destroy();
        this.floaters = this.floaters.filter((f) => f !== t);
      },
    });
  }

  // ---- HUD sync and game over ----

  private syncHud(): void {
    store.setHud({
      // Ambush HP is fractional (regen); the HUD shows whole points.
      hp: Math.max(0, Math.ceil(this.hp)),
      maxHp: this.mode === 'ambush' ? AMBU_MAX_HP : MAX_HP,
      flashCdRemaining: Math.round(this.flashCd * 10) / 10,
      elapsedMs: Math.round(this.elapsedMs / 100) * 100,
      score: Math.floor(this.score),
      jukes: this.jukes,
      avgReactionMs: this.sampler.average(),
      tier: this.tier,
    });
  }

  private gameOver(): void {
    audio.gameOver();
    this.moveTarget = null;
    this.targetRing.setVisible(false);
    this.comboT = null;
    this.comboFrom = null;
    if (this.pull) {
      this.destroyChain(this.pull.chain);
      this.pull = null;
    }
    this.rootT = 0;
    this.rootKind = null;
    this.cageGfx.clear();
    this.rootedText.setVisible(false);
    for (const c of this.casters) {
      if (c.windup) {
        this.sampler.drop(c.windup.reactionId);
        c.windup.aoeGfx?.destroy();
        c.windup = null;
      }
      this.resetCastVisuals(c);
      // The defeat backdrop is translucent; caster tokens and name
      // labels must not ghost through it.
      c.container.setVisible(false);
    }
    for (const p of [...this.projectiles]) this.removeProjectile(p);
    for (const f of this.floaters) f.destroy();
    this.floaters = [];
    for (const p of this.pings) p.destroy();
    this.pings = [];
    this.pendingSpawn = null;
    this.pingBurst = null;
    this.hitVignette.setAlpha(0);

    // The champion behind the most hits (Trainer) or the most damage
    // (Ambush) backs the defeat screen.
    let topHitter: ChampionId | null = null;
    let topValue = 0;
    for (const skill of Object.values(SKILLS)) {
      if (!skill) continue;
      const n =
        this.mode === 'ambush'
          ? (this.damageBySkill[skill.display] ?? 0)
          : (this.hitsBySkill[skill.display] ?? 0);
      if (n > topValue) {
        topValue = n;
        topHitter = skill.championId;
      }
    }

    store.endRun({
      mode: this.mode,
      survivalMs: Math.round(this.elapsedMs),
      score: Math.floor(this.score),
      jukes: this.jukes,
      dodges: this.dodges,
      hits: this.hits,
      hitsBySkill: { ...this.hitsBySkill },
      damageBySkill: this.mode === 'ambush' ? { ...this.damageBySkill } : undefined,
      topHitter,
      avgReactionMs: this.sampler.average(),
      bestReactionMs: this.sampler.best(),
    });
  }
}
