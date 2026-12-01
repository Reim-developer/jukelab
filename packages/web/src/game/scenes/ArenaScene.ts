import Phaser from 'phaser';
import {
  CASTER_CHAMPIONS,
  COMBO_DELAY_MS,
  DIFFICULTIES,
  JUKE_MARGIN,
  ReactionSampler,
  SKILLS,
  castIntervalMs,
  casterSpawnPoints,
  classifyDodge,
  clampToArena,
  comboChance,
  leadFactor,
  maxCasters,
  pointSegmentDistance,
  skillFor,
  speedMultiplier,
  tierAt,
  windupMs,
  type ChampionDef,
  type ChampionId,
  type DifficultyDef,
  type DifficultyId,
  type SkillDef,
  type SpawnPoint,
} from '@jukelab/game-core';
import {
  ARENA,
  CASTER_LIFETIME,
  FLASH_COOLDOWN,
  FLASH_RANGE,
  HUD_RECT,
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
}

interface Projectile {
  skill: SkillDef;
  caster: Caster;
  core: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  emitter: Phaser.GameObjects.Particles.ParticleEmitter;
  chain: Phaser.GameObjects.Graphics | null;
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
  chain: Phaser.GameObjects.Graphics;
  chainColor: number;
  linkColor: number;
}

const DEPTH = {
  map: 0,
  shimmer: 1,
  telegraph: 5,
  chain: 7,
  projectile: 8,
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

export class ArenaScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Container;
  private playerImg!: Phaser.GameObjects.Image;
  private targetRing!: Phaser.GameObjects.Arc;
  private shimmerGfx!: Phaser.GameObjects.Graphics;
  private cageGfx!: Phaser.GameObjects.Graphics;
  private rootedText!: Phaser.GameObjects.Text;

  private diff: DifficultyDef = DIFFICULTIES.normal;
  private casters: Caster[] = [];
  private projectiles: Projectile[] = [];
  private floaters: Phaser.GameObjects.Text[] = [];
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

    this.spawnPoints = casterSpawnPoints(ARENA, HUD_RECT);
    this.setupInput();

    store.registerController({
      start: (championId, difficulty) => this.beginRun(championId, difficulty),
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

  private beginRun(championId: ChampionId, difficulty: DifficultyId): void {
    this.tweens.killAll();
    this.clearEntities();
    this.diff = DIFFICULTIES[difficulty];

    this.hp = MAX_HP;
    this.score = 0;
    this.elapsedMs = 0;
    this.tier = 0;
    this.invulnT = 0;
    this.flashCd = 0;
    this.jukes = 0;
    this.dodges = 0;
    this.hits = 0;
    this.hitsBySkill = {};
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
    this.maintainCasters();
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
    } else {
      this.tweens.resumeAll();
      this.projectiles.forEach((p) => p.emitter.resume());
    }
  }

  private clearEntities(): void {
    for (const c of this.casters) {
      c.windup?.aoeGfx?.destroy();
      c.container.destroy();
      c.telegraphBand.destroy();
      c.telegraphLine.destroy();
    }
    this.casters = [];
    for (const p of this.projectiles) this.destroyProjectileVisuals(p);
    this.projectiles = [];
    for (const f of this.floaters) f.destroy();
    this.floaters = [];
    if (this.pull) {
      this.pull.chain.destroy();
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
    p.chain?.destroy();
    p.core.destroy();
    p.glow.destroy();
    this.time.delayedCall(350, () => p.emitter.destroy());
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
      this.maintainCasters();
    }

    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.flashCd > 0) this.flashCd = Math.max(0, this.flashCd - dt);

    this.updatePlayer(dt);
    this.updateCombo(dt);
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
    const emitter = this.add.particles(x, y, 'spark', {
      speed: { min: 40, max: 160 },
      lifespan: 320,
      quantity: 14,
      scale: { start: 0.7, end: 0 },
      tint,
      blendMode: 'ADD',
      emitting: false,
    });
    emitter.setDepth(DEPTH.fx);
    emitter.explode(14, x, y);
    this.time.delayedCall(400, () => emitter.destroy());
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
    if (this.rootKind === 'lux') {
      // Golden light cage: vertical bars inside a ring.
      g.lineStyle(3, 0xf5d76e, 0.95);
      for (let i = -2; i <= 2; i++) {
        g.lineBetween(x + i * 11, y - 26, x + i * 11, y + 26);
      }
      g.lineStyle(2, 0xfff3c4, 0.85);
      g.strokeEllipse(x, y, 58, 62);
    } else {
      // Morgana's dark chains: ring with crossed links.
      g.lineStyle(3, 0x9b59b6, 0.95);
      g.strokeCircle(x, y, 30);
      g.lineStyle(3, 0x7d3c98, 0.95);
      g.lineBetween(x - 24, y - 24, x + 24, y + 24);
      g.lineBetween(x + 24, y - 24, x - 24, y + 24);
      g.lineStyle(2, 0xc39bd3, 0.9);
      for (const t of [-0.5, 0, 0.5]) {
        g.strokeCircle(x + t * 34, y + t * 34, 4);
        g.strokeCircle(x - t * 34, y + t * 34, 4);
      }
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
      chain: this.add.graphics().setDepth(DEPTH.chain),
      chainColor: kind === 'pull' ? 0xb8c4cc : 0x63e6be,
      linkColor: kind === 'pull' ? 0x8fa3ad : 0x2f9e77,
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
      pull.chain.destroy();
      this.pull = null;
    }
  }

  private drawChain(
    gfx: Phaser.GameObjects.Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: number,
    linkColor: number,
  ): void {
    gfx.clear();
    gfx.lineStyle(3, color, 0.9);
    gfx.lineBetween(x1, y1, x2, y2);
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const links = Math.floor(dist / 16);
    gfx.lineStyle(2, linkColor, 0.9);
    for (let i = 1; i < links; i++) {
      const t = i / links;
      gfx.strokeCircle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 3.5);
    }
  }

  // ---- Casters ----

  private maintainCasters(): void {
    const want = maxCasters(this.diff, this.tier);
    while (this.casters.length < want) {
      if (!this.spawnCaster()) break;
    }
  }

  private spawnCaster(): boolean {
    const usedSpawns = new Set(this.casters.map((c) => c.spawnIndex));
    const free = this.spawnPoints
      .map((spawn, index) => ({ spawn, index }))
      .filter((s) => !usedSpawns.has(s.index));
    if (free.length === 0) return false;
    const { spawn, index } = free[Math.floor(Math.random() * free.length)]!;

    const usedChamps = new Set(this.casters.map((c) => c.champ.id));
    const pool = CASTER_CHAMPIONS.filter((c) => !usedChamps.has(c.id));
    const champPool = pool.length > 0 ? pool : CASTER_CHAMPIONS;
    const champ = champPool[Math.floor(Math.random() * champPool.length)]!;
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
      .rectangle(0, 0, 1100, 3, 0xff5b6e, 0.3)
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
      lifeT: CASTER_LIFETIME + rand(-3, 3),
      castT: rand(0.8, 1.6),
      windup: null,
      telegraphBand: band,
      telegraphLine: line,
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
    return true;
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
          caster.telegraphLine.setAlpha(0.25 + 0.65 * progress);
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
        if (store.phase === 'playing') this.maintainCasters();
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
    audio.cast(skill.castPitch);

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
        .setSize(skill.range, 3)
        .setVisible(true);
    }

    // From tier 3, a cast can combo into a second cast from another
    // caster aimed at wherever the player is when it starts.
    if (!isCombo && Math.random() < comboChance(this.tier)) {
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
    audio.whoosh();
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
    chain: Phaser.GameObjects.Graphics | null;
  } {
    const isFist = skill.id === 'BlitzcrankQ';
    const isHook = skill.id === 'ThreshQ';
    const isBolt = skill.id === 'EzrealQ';

    const glow = this.add
      .image(x, y, 'spark')
      .setTint(skill.glowColor)
      .setAlpha(0.5)
      .setDisplaySize(isBolt ? skill.width * 1.3 : skill.width * 1.9, skill.width * 1.9)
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

    const emitter = this.add.particles(x, y, 'spark', this.trailConfig(skill));
    emitter.setDepth(DEPTH.projectile);
    emitter.startFollow(core);

    const chain = skill.pull || skill.drag ? this.add.graphics().setDepth(DEPTH.chain) : null;

    return { core, glow, emitter, chain };
  }

  private trailConfig(skill: SkillDef): Phaser.Types.GameObjects.Particles.ParticleEmitterConfig {
    switch (skill.id) {
      case 'MorganaQ':
        // Slow, fat, wispy dark trail.
        return {
          speed: { min: 5, max: 25 },
          lifespan: 520,
          quantity: 1,
          frequency: 30,
          scale: { start: 0.9, end: 0 },
          tint: skill.glowColor,
          blendMode: 'ADD',
        };
      case 'EzrealQ':
        return {
          speed: { min: 5, max: 30 },
          lifespan: 180,
          quantity: 1,
          frequency: 16,
          scale: { start: 0.35, end: 0 },
          tint: skill.color,
          blendMode: 'ADD',
        };
      case 'AhriQ':
        return {
          speed: { min: 5, max: 35 },
          lifespan: 320,
          quantity: 1,
          frequency: 20,
          scale: { start: 0.5, end: 0 },
          tint: [0xff9ad5, 0x7ab8ff],
          blendMode: 'ADD',
        };
      case 'BlitzcrankQ':
        return {
          speed: { min: 10, max: 50 },
          lifespan: 200,
          quantity: 1,
          frequency: 20,
          scale: { start: 0.3, end: 0 },
          tint: skill.glowColor,
          blendMode: 'ADD',
        };
      case 'ThreshQ':
        return {
          speed: { min: 5, max: 30 },
          lifespan: 340,
          quantity: 1,
          frequency: 24,
          scale: { start: 0.45, end: 0 },
          tint: skill.glowColor,
          blendMode: 'ADD',
        };
      default:
        return {
          speed: { min: 5, max: 40 },
          lifespan: 300,
          quantity: 1,
          frequency: 22,
          scale: { start: 0.5, end: 0 },
          tint: skill.glowColor,
          blendMode: 'ADD',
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
      if (this.invulnT <= 0) this.applyHit(skill, caster);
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
      const flames = this.add.particles(w.aimX, w.aimY, 'spark', {
        angle: { min: 240, max: 300 },
        speed: { min: 80, max: 230 },
        lifespan: 520,
        quantity: 26,
        scale: { start: 0.9, end: 0 },
        tint: [0xffb36b, 0xe74c3c, 0xf39c12],
        blendMode: 'ADD',
        emitting: false,
      });
      flames.setDepth(DEPTH.fx);
      flames.explode(26, w.aimX, w.aimY);
      this.time.delayedCall(600, () => flames.destroy());
    } else {
      this.burst(w.aimX, w.aimY, 0xbfe6ff);
      this.burst(w.aimX, w.aimY, skill.glowColor);
    }
    audio.blast();
    this.cameras.main.shake(70, 0.002);
    w.aoeGfx?.destroy();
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
        } else {
          this.finishProjectile(p);
          this.removeProjectile(p);
        }
      }
    }
  }

  private removeProjectile(p: Projectile): void {
    // gameOver() sweeps all projectiles mid-loop; guard against a
    // second removal of the same projectile.
    if (!this.projectiles.includes(p)) return;
    this.sampler.drop(p.reactionId);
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

  private applyHit(skill: SkillDef, caster: Caster): void {
    this.hp--;
    this.hits++;
    this.hitsBySkill[skill.display] = (this.hitsBySkill[skill.display] ?? 0) + 1;
    this.invulnT = INVULN_SECONDS;
    audio.hit();
    this.cameras.main.flash(120, 170, 30, 40);
    this.cameras.main.shake(120, 0.004);
    this.burst(this.player.x, this.player.y, skill.color);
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
      audio.root();
    } else if (skill.pull) {
      audio.pull();
      this.startPull('pull', caster);
    } else if (skill.drag) {
      audio.pull();
      this.startPull('drag', caster);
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
      hp: Math.max(0, this.hp),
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
      this.pull.chain.destroy();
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
    }
    for (const p of [...this.projectiles]) this.removeProjectile(p);

    // The champion behind the most hits backs the defeat screen.
    let topHitter: ChampionId | null = null;
    let topHits = 0;
    for (const skill of Object.values(SKILLS)) {
      if (!skill) continue;
      const n = this.hitsBySkill[skill.display] ?? 0;
      if (n > topHits) {
        topHits = n;
        topHitter = skill.championId;
      }
    }

    store.endRun({
      survivalMs: Math.round(this.elapsedMs),
      score: Math.floor(this.score),
      jukes: this.jukes,
      dodges: this.dodges,
      hits: this.hits,
      hitsBySkill: { ...this.hitsBySkill },
      topHitter,
      avgReactionMs: this.sampler.average(),
      bestReactionMs: this.sampler.best(),
    });
  }
}
