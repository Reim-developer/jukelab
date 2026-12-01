import Phaser from 'phaser';
import {
  ARENA,
  CASTER_CHAMPIONS,
  CASTER_LIFETIME,
  DIFFICULTIES,
  FLASH_COOLDOWN,
  FLASH_RANGE,
  INTERVAL_FLOOR,
  INTERVAL_RAMP,
  INVULN_SECONDS,
  JUKE_MARGIN,
  MAX_HP,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  RAMP_SECONDS,
  SCORE_DODGE,
  SCORE_JUKE,
  SCORE_PER_SECOND,
  SPEED_CAP,
  SPEED_RAMP_PER_TIER,
  VIEW_H,
  VIEW_W,
  desiredCasters,
} from './config';
import type { ChampionDef, ChampionId, DifficultyDef, DifficultyId } from './types';
import { store } from './store';
import { audio } from './audio';

// All gameplay lives in this scene: movement, Flash, casters, generic
// straight-line projectiles, hit/juke detection, and the reaction-time
// stat. React renders every menu/HUD element around the canvas.

interface Slot {
  id: number;
  x: number;
  y: number;
  /** Off-arena point the caster slides in from / out to. */
  edgeX: number;
  edgeY: number;
}

// Caster stand positions: four corners and four edge midpoints.
const SLOTS: Slot[] = [
  { id: 0, x: 120, y: 120, edgeX: -40, edgeY: -40 },
  { id: 1, x: VIEW_W - 120, y: 120, edgeX: VIEW_W + 40, edgeY: -40 },
  { id: 2, x: 120, y: VIEW_H - 120, edgeX: -40, edgeY: VIEW_H + 40 },
  { id: 3, x: VIEW_W - 120, y: VIEW_H - 120, edgeX: VIEW_W + 40, edgeY: VIEW_H + 40 },
  { id: 4, x: VIEW_W / 2, y: 95, edgeX: VIEW_W / 2, edgeY: -40 },
  { id: 5, x: VIEW_W / 2, y: VIEW_H - 95, edgeX: VIEW_W / 2, edgeY: VIEW_H + 40 },
  { id: 6, x: 95, y: VIEW_H / 2, edgeX: -40, edgeY: VIEW_H / 2 },
  { id: 7, x: VIEW_W - 95, y: VIEW_H / 2, edgeX: VIEW_W + 40, edgeY: VIEW_H / 2 },
];

interface Windup {
  t: number;
  total: number;
  dirX: number;
  dirY: number;
  speed: number;
  width: number;
  reactionId: number;
}

interface Caster {
  champ: ChampionDef;
  slot: Slot;
  container: Phaser.GameObjects.Container;
  state: 'enter' | 'active' | 'leave';
  lifeT: number;
  castT: number;
  windup: Windup | null;
  telegraphBand: Phaser.GameObjects.Rectangle;
  telegraphLine: Phaser.GameObjects.Rectangle;
}

interface Projectile {
  img: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  emitter: Phaser.GameObjects.Particles.ParticleEmitter;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  width: number;
  minDist: number;
  hit: boolean;
  casterName: string;
  reactionId: number;
  traveled: number;
}

interface ReactionPending {
  id: number;
  startMs: number;
}

const DEPTH = { arena: 0, telegraph: 5, projectile: 8, caster: 10, player: 12, fx: 20, vignette: 24 };

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Distance from point (px,py) to segment (x1,y1)-(x2,y2). */
function segmentDistance(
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
  t = clamp(t, 0, 1);
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

export class ArenaScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Container;
  private playerImg!: Phaser.GameObjects.Image;
  private targetRing!: Phaser.GameObjects.Arc;

  private diff: DifficultyDef = DIFFICULTIES.normal;
  private casters: Caster[] = [];
  private projectiles: Projectile[] = [];
  private floaters: Phaser.GameObjects.Text[] = [];

  private hp = MAX_HP;
  private score = 0;
  private elapsed = 0; // seconds
  private elapsedMs = 0;
  private tier = 0;
  private invulnT = 0;
  private flashCd = 0;
  private jukes = 0;
  private dodges = 0;
  private hits = 0;
  private hitsByCaster: Record<string, number> = {};

  private moveTarget: { x: number; y: number } | null = null;
  private velX = 0;
  private velY = 0;
  private lastDirX = 1;
  private lastDirY = 0;

  private castSeq = 0;
  private pendingReactions: ReactionPending[] = [];
  private reactionSamples: number[] = [];

  constructor() {
    super('Arena');
  }

  create(): void {
    this.drawArena();
    this.add
      .image(VIEW_W / 2, VIEW_H / 2, 'vignette')
      .setDepth(DEPTH.vignette)
      .setScrollFactor(0);

    this.targetRing = this.add
      .circle(0, 0, 9, 0x000000, 0)
      .setStrokeStyle(2, 0x37e08b, 0.9)
      .setDepth(DEPTH.fx)
      .setVisible(false);

    this.playerImg = this.add.image(0, 0, `champ-${store.championId}`).setDisplaySize(52, 52);
    const ring = this.add
      .circle(0, 0, 27, 0x000000, 0)
      .setStrokeStyle(3, 0x0ac8b9, 1);
    this.player = this.add
      .container(VIEW_W / 2, VIEW_H / 2, [this.playerImg, ring])
      .setDepth(DEPTH.player);

    this.setupInput();

    // Keep the idle token in sync with the menu selection. Unsubscribe
    // when the scene shuts down so a remounted game never double-fires.
    const unsubscribe = store.subscribe(() => {
      if (store.phase === 'menu') {
        this.playerImg.setTexture(`champ-${store.championId}`);
      }
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    this.events.once(Phaser.Scenes.Events.DESTROY, unsubscribe);

    store.registerController({
      start: (championId, difficulty) => this.beginRun(championId, difficulty),
      pause: () => this.setPaused(true),
      resume: () => this.setPaused(false),
      quitToMenu: () => this.toMenu(),
    });
  }

  private drawArena(): void {
    const g = this.add.graphics().setDepth(DEPTH.arena);
    g.fillStyle(0x0a1428, 1);
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.fillStyle(0x0d1b33, 1);
    g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

    g.lineStyle(1, 0xffffff, 0.045);
    for (let x = ARENA.x; x <= ARENA.x + ARENA.w; x += 40) {
      g.lineBetween(x, ARENA.y, x, ARENA.y + ARENA.h);
    }
    for (let y = ARENA.y; y <= ARENA.y + ARENA.h; y += 40) {
      g.lineBetween(ARENA.x, y, ARENA.x + ARENA.w, y);
    }

    g.lineStyle(2, 0xc8aa6e, 0.22);
    g.strokeCircle(VIEW_W / 2, VIEW_H / 2, 95);
    g.lineStyle(2, 0x2b4a8f, 0.9);
    g.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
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
    this.elapsed = 0;
    this.elapsedMs = 0;
    this.tier = 0;
    this.invulnT = 0;
    this.flashCd = 0;
    this.jukes = 0;
    this.dodges = 0;
    this.hits = 0;
    this.hitsByCaster = {};
    this.moveTarget = null;
    this.velX = 0;
    this.velY = 0;
    this.pendingReactions = [];
    this.reactionSamples = [];

    this.playerImg.setTexture(`champ-${championId}`);
    this.player.setPosition(VIEW_W / 2, VIEW_H / 2).setAlpha(1).setVisible(true);
    this.maintainCasters();
    this.syncHud();
  }

  private toMenu(): void {
    this.tweens.killAll();
    this.clearEntities();
    this.moveTarget = null;
    this.player.setPosition(VIEW_W / 2, VIEW_H / 2).setAlpha(1);
    this.playerImg.setTexture(`champ-${store.championId}`);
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
      c.container.destroy();
      c.telegraphBand.destroy();
      c.telegraphLine.destroy();
    }
    this.casters = [];
    for (const p of this.projectiles) this.destroyProjectileVisuals(p);
    this.projectiles = [];
    for (const f of this.floaters) f.destroy();
    this.floaters = [];
    this.targetRing.setVisible(false);
  }

  private destroyProjectileVisuals(p: Projectile): void {
    p.emitter.stopFollow();
    p.emitter.stop();
    p.img.destroy();
    p.glow.destroy();
    this.time.delayedCall(350, () => p.emitter.destroy());
  }

  // ---- Main loop ----

  update(_time: number, delta: number): void {
    if (store.phase !== 'playing') return;
    const dt = Math.min(delta / 1000, 0.05);
    this.elapsed += dt;
    this.elapsedMs += dt * 1000;
    this.score += SCORE_PER_SECOND * dt;

    const newTier = Math.floor(this.elapsed / RAMP_SECONDS);
    if (newTier !== this.tier) {
      this.tier = newTier;
      this.maintainCasters();
    }

    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.flashCd > 0) this.flashCd = Math.max(0, this.flashCd - dt);

    this.updatePlayer(dt);
    this.updateCasters(dt);
    this.updateProjectiles(dt);
    this.syncHud();
  }

  private updatePlayer(dt: number): void {
    const pointer = this.input.activePointer;
    if (pointer.rightButtonDown()) {
      this.setMoveTarget(pointer.worldX, pointer.worldY, false);
    }

    const prevX = this.player.x;
    const prevY = this.player.y;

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

    this.player.setPosition(
      clamp(this.player.x, ARENA.x + PLAYER_RADIUS, ARENA.x + ARENA.w - PLAYER_RADIUS),
      clamp(this.player.y, ARENA.y + PLAYER_RADIUS, ARENA.y + ARENA.h - PLAYER_RADIUS),
    );

    if (dt > 0) {
      this.velX = (this.player.x - prevX) / dt;
      this.velY = (this.player.y - prevY) / dt;
    }

    if (this.moveTarget) {
      this.targetRing.setPosition(this.moveTarget.x, this.moveTarget.y).setVisible(true);
    } else {
      this.targetRing.setVisible(false);
    }

    // Blink while invulnerable so the grace window reads clearly.
    if (this.invulnT > 0) {
      this.player.setAlpha(Math.floor(this.elapsedMs / 70) % 2 === 0 ? 0.45 : 0.95);
    } else {
      this.player.setAlpha(1);
    }
  }

  private setMoveTarget(x: number, y: number, isNewInput: boolean): void {
    this.moveTarget = {
      x: clamp(x, ARENA.x + PLAYER_RADIUS, ARENA.x + ARENA.w - PLAYER_RADIUS),
      y: clamp(y, ARENA.y + PLAYER_RADIUS, ARENA.y + ARENA.h - PLAYER_RADIUS),
    };
    if (isNewInput) {
      this.registerInput();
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
    if (store.phase !== 'playing' || this.flashCd > 0) return;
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
    this.player.setPosition(
      clamp(fromX + (dx / dist) * jump, ARENA.x + PLAYER_RADIUS, ARENA.x + ARENA.w - PLAYER_RADIUS),
      clamp(fromY + (dy / dist) * jump, ARENA.y + PLAYER_RADIUS, ARENA.y + ARENA.h - PLAYER_RADIUS),
    );
    this.flashCd = FLASH_COOLDOWN;
    // A teleport is not movement; zero velocity so the next cast's
    // lead prediction is not thrown off by the jump.
    this.velX = 0;
    this.velY = 0;
    this.registerInput();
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

  // ---- Casters ----

  private maintainCasters(): void {
    const want = desiredCasters(this.diff, this.tier);
    while (this.casters.length < want) {
      if (!this.spawnCaster()) break;
    }
  }

  private spawnCaster(): boolean {
    const usedSlots = new Set(this.casters.map((c) => c.slot.id));
    const freeSlots = SLOTS.filter((s) => !usedSlots.has(s.id));
    if (freeSlots.length === 0) return false;
    const slot = freeSlots[Math.floor(Math.random() * freeSlots.length)];

    const usedChamps = new Set(this.casters.map((c) => c.champ.id));
    const pool = CASTER_CHAMPIONS.filter((c) => !usedChamps.has(c.id));
    const champ = (pool.length > 0 ? pool : CASTER_CHAMPIONS)[
      Math.floor(Math.random() * (pool.length > 0 ? pool.length : CASTER_CHAMPIONS.length))
    ];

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
    const container = this.add
      .container(slot.edgeX, slot.edgeY, [img, ring, label])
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
      slot,
      container,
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
      x: slot.x,
      y: slot.y,
      duration: 450,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (caster.state === 'enter') caster.state = 'active';
      },
    });
    return true;
  }

  private updateCasters(dt: number): void {
    for (const caster of [...this.casters]) {
      if (caster.state !== 'active') continue;

      caster.lifeT -= dt;
      if (caster.lifeT <= 0) {
        this.startLeave(caster);
        continue;
      }

      if (caster.windup) {
        const w = caster.windup;
        w.t -= dt;
        const progress = 1 - Math.max(0, w.t) / w.total;
        caster.telegraphBand.setAlpha(0.05 + 0.11 * progress);
        caster.telegraphLine.setAlpha(0.25 + 0.65 * progress);
        if (w.t <= 0) this.fire(caster);
      } else {
        caster.castT -= dt;
        if (caster.castT <= 0) this.startCast(caster);
      }
    }
  }

  private startLeave(caster: Caster): void {
    caster.state = 'leave';
    if (caster.windup) {
      this.dropReaction(caster.windup.reactionId);
      caster.windup = null;
    }
    caster.telegraphBand.setVisible(false);
    caster.telegraphLine.setVisible(false);
    this.tweens.add({
      targets: caster.container,
      x: caster.slot.edgeX,
      y: caster.slot.edgeY,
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

  private castInterval(): number {
    const base = Math.max(
      INTERVAL_FLOOR,
      this.diff.castInterval * Math.pow(INTERVAL_RAMP, this.tier),
    );
    return base * rand(0.8, 1.2);
  }

  private startCast(caster: Caster): void {
    const speedLo = Math.min(this.diff.speed[0] + this.tier * SPEED_RAMP_PER_TIER, 1100);
    const speedHi = Math.min(this.diff.speed[1] + this.tier * SPEED_RAMP_PER_TIER, SPEED_CAP);
    const speed = rand(speedLo, speedHi);
    const width = rand(this.diff.width[0], this.diff.width[1]);
    const windup = rand(this.diff.windup[0], this.diff.windup[1]);

    // Aim at the player plus a lead based on current velocity, so moving
    // in a straight line is not a free dodge on higher difficulties.
    const cx = caster.container.x;
    const cy = caster.container.y;
    const dist = Math.hypot(this.player.x - cx, this.player.y - cy);
    const travel = dist / speed;
    const aimX = this.player.x + this.velX * this.diff.lead * travel;
    const aimY = this.player.y + this.velY * this.diff.lead * travel;
    const adx = aimX - cx;
    const ady = aimY - cy;
    const alen = Math.max(1, Math.hypot(adx, ady));

    const reactionId = ++this.castSeq;
    this.pendingReactions.push({ id: reactionId, startMs: this.elapsedMs });

    caster.windup = {
      t: windup,
      total: windup,
      dirX: adx / alen,
      dirY: ady / alen,
      speed,
      width,
      reactionId,
    };

    const angle = Math.atan2(ady, adx);
    caster.telegraphBand
      .setPosition(cx, cy)
      .setRotation(angle)
      .setSize(1100, width)
      .setVisible(true);
    caster.telegraphLine.setPosition(cx, cy).setRotation(angle).setVisible(true);
    audio.cast();
  }

  private fire(caster: Caster): void {
    const w = caster.windup;
    if (!w) return;
    caster.windup = null;
    caster.telegraphBand.setVisible(false);
    caster.telegraphLine.setVisible(false);
    caster.castT = this.castInterval();

    const x = caster.container.x + w.dirX * 32;
    const y = caster.container.y + w.dirY * 32;

    const glow = this.add
      .image(x, y, 'spark')
      .setTint(0xff5533)
      .setAlpha(0.55)
      .setDisplaySize(w.width * 1.7, w.width * 1.7)
      .setDepth(DEPTH.projectile);
    const img = this.add
      .image(x, y, 'spark')
      .setTint(0xffcc66)
      .setDisplaySize(w.width * 0.75, w.width * 0.75)
      .setDepth(DEPTH.projectile);
    const emitter = this.add.particles(x, y, 'spark', {
      speed: { min: 5, max: 40 },
      lifespan: 280,
      quantity: 1,
      frequency: 24,
      scale: { start: 0.45, end: 0 },
      tint: 0xff7733,
      blendMode: 'ADD',
    });
    emitter.setDepth(DEPTH.projectile);
    emitter.startFollow(img);

    this.projectiles.push({
      img,
      glow,
      emitter,
      x,
      y,
      prevX: x,
      prevY: y,
      vx: w.dirX * w.speed,
      vy: w.dirY * w.speed,
      width: w.width,
      minDist: Number.POSITIVE_INFINITY,
      hit: false,
      casterName: caster.champ.name,
      reactionId: w.reactionId,
      traveled: 0,
    });
    audio.whoosh();
  }

  // ---- Projectiles, hits, jukes ----

  private updateProjectiles(dt: number): void {
    for (const p of [...this.projectiles]) {
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.traveled += Math.hypot(p.vx, p.vy) * dt;
      p.img.setPosition(p.x, p.y);
      p.glow.setPosition(p.x, p.y);

      // Closest approach of the swept segment to the player center drives
      // both hit detection and the juke near-miss check.
      const d = segmentDistance(this.player.x, this.player.y, p.prevX, p.prevY, p.x, p.y);
      if (d < p.minDist) p.minDist = d;

      const hitRadius = PLAYER_RADIUS + p.width / 2;
      if (!p.hit && this.invulnT <= 0 && d < hitRadius) {
        p.hit = true;
        this.applyHit(p);
        this.removeProjectile(p);
        continue;
      }

      const out =
        p.x < -80 || p.x > VIEW_W + 80 || p.y < -80 || p.y > VIEW_H + 80 || p.traveled > 1500;
      if (out) {
        this.resolveDodge(p);
        this.removeProjectile(p);
      }
    }
  }

  private removeProjectile(p: Projectile): void {
    // gameOver() sweeps all projectiles mid-loop; guard against a
    // second removal of the same projectile.
    if (!this.projectiles.includes(p)) return;
    this.dropReaction(p.reactionId);
    this.destroyProjectileVisuals(p);
    this.projectiles = this.projectiles.filter((q) => q !== p);
  }

  private resolveDodge(p: Projectile): void {
    const jukeThreshold = PLAYER_RADIUS + p.width / 2 + JUKE_MARGIN;
    if (p.minDist < jukeThreshold) {
      this.jukes++;
      this.score += SCORE_JUKE;
      audio.juke();
      this.floatText(`JUKE! +${SCORE_JUKE}`, '#0ac8b9');
    } else {
      this.dodges++;
      this.score += SCORE_DODGE;
    }
  }

  private applyHit(p: Projectile): void {
    this.hp--;
    this.hits++;
    this.hitsByCaster[p.casterName] = (this.hitsByCaster[p.casterName] ?? 0) + 1;
    this.invulnT = INVULN_SECONDS;
    audio.hit();
    this.cameras.main.flash(120, 170, 30, 40);
    this.cameras.main.shake(120, 0.004);
    this.burst(this.player.x, this.player.y, 0xe84057);
    this.syncHud();
    if (this.hp <= 0) this.gameOver();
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

  // ---- Reaction-time stat ----

  /** A fresh move/flash input resolves every cast started before it. */
  private registerInput(): void {
    if (this.pendingReactions.length === 0) return;
    for (const r of this.pendingReactions) {
      this.reactionSamples.push(this.elapsedMs - r.startMs);
    }
    this.pendingReactions = [];
  }

  private dropReaction(id: number): void {
    this.pendingReactions = this.pendingReactions.filter((r) => r.id !== id);
  }

  private avgReaction(): number | null {
    if (this.reactionSamples.length === 0) return null;
    const sum = this.reactionSamples.reduce((a, b) => a + b, 0);
    return Math.round(sum / this.reactionSamples.length);
  }

  // ---- HUD sync and game over ----

  private syncHud(): void {
    store.setHud({
      hp: Math.max(0, this.hp),
      flashCdRemaining: Math.round(this.flashCd * 10) / 10,
      elapsedMs: Math.round(this.elapsedMs / 100) * 100,
      score: Math.floor(this.score),
      jukes: this.jukes,
      avgReactionMs: this.avgReaction(),
      tier: this.tier,
    });
  }

  private gameOver(): void {
    audio.gameOver();
    this.moveTarget = null;
    this.targetRing.setVisible(false);
    for (const c of this.casters) {
      c.telegraphBand.setVisible(false);
      c.telegraphLine.setVisible(false);
    }
    for (const p of [...this.projectiles]) this.removeProjectile(p);
    store.endRun({
      survivalMs: Math.round(this.elapsedMs),
      score: Math.floor(this.score),
      jukes: this.jukes,
      dodges: this.dodges,
      hits: this.hits,
      hitsByCaster: { ...this.hitsByCaster },
      avgReactionMs: this.avgReaction(),
      bestReactionMs:
        this.reactionSamples.length > 0 ? Math.round(Math.min(...this.reactionSamples)) : null,
    });
  }
}
