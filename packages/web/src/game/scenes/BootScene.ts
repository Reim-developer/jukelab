import Phaser from 'phaser';
import { ALL_CHAMPIONS, CASTER_CHAMPIONS, skillFor } from '@jukelab/game-core';
import { VIEW_H, VIEW_W } from '@/game/config';
import {
  championIconUrl,
  flashIconUrl,
  getDdragonVersion,
  getSpellIds,
  spellIconUrl,
} from '@/game/assets/ddragon';
import { store } from '@/game/store';

// Loads champion icons and ability icons from Data Dragon and bakes
// them into textures. Any icon that fails to load (offline, CDN
// hiccup) falls back to a generated token so the game always runs.
// The fist/hook/core sprites are drawn here by hand.

const TOKEN_SIZE = 96;

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    const label = this.add
      .text(VIEW_W / 2, VIEW_H / 2, 'Loading…', {
        fontFamily: 'Inter, sans-serif',
        fontSize: '22px',
        color: '#c8aa6e',
      })
      .setOrigin(0.5);
    void this.loadIcons(label);
  }

  private async loadIcons(label: Phaser.GameObjects.Text): Promise<void> {
    const version = await getDdragonVersion();
    store.setDdragonVersion(version);
    const spellIds = await getSpellIds(CASTER_CHAMPIONS.map((c) => c.id));
    store.setSpellIds(spellIds);

    for (const champ of ALL_CHAMPIONS) {
      this.load.image(`raw-${champ.id}`, championIconUrl(version, champ.id));
    }
    this.load.image('raw-flash', flashIconUrl(version));
    for (const champ of CASTER_CHAMPIONS) {
      const skill = skillFor(champ.id);
      const spellId = spellIds[champ.id]?.[skill.key === 'W' ? 'W' : 'Q'];
      if (spellId) {
        this.load.image(`raw-spell-${champ.id}`, spellIconUrl(version, spellId));
      }
    }

    // 'complete' fires even when individual files fail, but a stalled
    // connection must not hang the boot: after 10s, proceed with
    // whatever arrived and let the fallbacks cover the rest.
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      this.buildTextures();
      label.destroy();
      store.setPhaserReady(true);
      this.scene.start('Arena');
    };
    this.load.once('complete', finish);
    this.time.delayedCall(10_000, finish);
    this.load.start();
  }

  private buildTextures(): void {
    for (const champ of ALL_CHAMPIONS) {
      const key = `champ-${champ.id}`;
      const raw = `raw-${champ.id}`;
      const source = this.textures.exists(raw) ? this.textures.get(raw).getSourceImage() : null;
      if (source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) {
        this.makeCircularToken(key, source);
      } else {
        this.makeFallbackToken(key, champ.name, champ.color);
      }
    }

    for (const champ of CASTER_CHAMPIONS) {
      const key = `spell-${champ.id}`;
      const raw = `raw-spell-${champ.id}`;
      const source = this.textures.exists(raw) ? this.textures.get(raw).getSourceImage() : null;
      if (source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) {
        const ct = this.textures.createCanvas(key, 64, 64);
        if (ct) {
          ct.getContext().drawImage(source, 0, 0, 64, 64);
          ct.refresh();
        }
      } else {
        this.makeSpellFallback(key, skillFor(champ.id).key, champ.color);
      }
    }

    const flashSource = this.textures.exists('raw-flash')
      ? this.textures.get('raw-flash').getSourceImage()
      : null;
    if (flashSource instanceof HTMLImageElement || flashSource instanceof HTMLCanvasElement) {
      const ct = this.textures.createCanvas('flash', 64, 64);
      if (ct) {
        const ctx = ct.getContext();
        ctx.drawImage(flashSource, 0, 0, 64, 64);
        ct.refresh();
      }
    } else {
      this.makeSpellFallback('flash', 'F', 0x1b2a4a);
    }

    // Soft round sprite for glows and particle trails.
    const spark = this.textures.createCanvas('spark', 32, 32);
    if (spark) {
      const ctx = spark.getContext();
      const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 32);
      spark.refresh();
    }

    // Crisper orb core for projectile bodies.
    const core = this.textures.createCanvas('core', 48, 48);
    if (core) {
      const ctx = core.getContext();
      const grad = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.82, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 48, 48);
      core.refresh();
    }

    this.makeFistTexture();
    this.makeHookTexture();
    this.makeParticleTextures();

    // Darkened edges over the arena.
    const vignette = this.textures.createCanvas('vignette', VIEW_W, VIEW_H);
    if (vignette) {
      const ctx = vignette.getContext();
      const grad = ctx.createRadialGradient(
        VIEW_W / 2,
        VIEW_H / 2,
        VIEW_H * 0.35,
        VIEW_W / 2,
        VIEW_H / 2,
        VIEW_W * 0.62,
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.5)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      vignette.refresh();
    }
  }

  /** Blitzcrank's metal fist, drawn pointing right (+x). */
  private makeFistTexture(): void {
    const ct = this.textures.createCanvas('fist', 64, 64);
    if (!ct) return;
    const ctx = ct.getContext();
    ctx.lineJoin = 'round';

    // Wrist cuff.
    ctx.fillStyle = '#7d8a94';
    ctx.strokeStyle = '#454f57';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(2, 22, 14, 20, 4);
    ctx.fill();
    ctx.stroke();

    // Fist body.
    ctx.fillStyle = '#aeb9c2';
    ctx.beginPath();
    ctx.roundRect(14, 12, 34, 40, 10);
    ctx.fill();
    ctx.stroke();

    // Knuckle segments on the striking face.
    ctx.fillStyle = '#c3ced6';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.roundRect(42, 13 + i * 10, 12, 8, 3);
      ctx.fill();
      ctx.stroke();
    }

    // Orange knuckle plate and rivets.
    ctx.fillStyle = '#e67e22';
    ctx.beginPath();
    ctx.roundRect(24, 26, 16, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#454f57';
    const rivets: [number, number][] = [
      [20, 18],
      [20, 46],
      [36, 18],
      [36, 46],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ct.refresh();
  }

  /** Thresh's spectral hook, drawn pointing right (+x). */
  private makeHookTexture(): void {
    const ct = this.textures.createCanvas('hook', 64, 64);
    if (!ct) return;
    const ctx = ct.getContext();
    ctx.lineCap = 'round';

    // Shank ring at the base.
    ctx.strokeStyle = '#5d7268';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(10, 32, 7, 0, Math.PI * 2);
    ctx.stroke();

    // Curved hook body.
    ctx.strokeStyle = '#9fb4a8';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(16, 32);
    ctx.quadraticCurveTo(40, 30, 46, 16);
    ctx.stroke();

    // Inner curve shading.
    ctx.strokeStyle = '#cfe8da';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(18, 30);
    ctx.quadraticCurveTo(38, 28, 44, 17);
    ctx.stroke();

    // Pointed tip.
    ctx.fillStyle = '#9fb4a8';
    ctx.beginPath();
    ctx.moveTo(42, 8);
    ctx.lineTo(52, 14);
    ctx.lineTo(43, 20);
    ctx.closePath();
    ctx.fill();

    // Spectral glow dots.
    ctx.fillStyle = 'rgba(99,230,190,0.85)';
    const glowDots: [number, number][] = [
      [24, 44],
      [34, 40],
      [44, 30],
    ];
    for (const [gx, gy] of glowDots) {
      ctx.beginPath();
      ctx.arc(gx, gy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ct.refresh();
  }

  /**
   * Small generated sprites for particle work: soft glow, hard dot,
   * four-point sparkle, heart, flame blob, smoke puff and chain link.
   * All drawn in code — the repo ships no image files for effects.
   */
  private makeParticleTextures(): void {
    const radial = (key: string, size: number, stops: [number, string][]) => {
      const ct = this.textures.createCanvas(key, size, size);
      if (!ct) return;
      const ctx = ct.getContext();
      const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      for (const [at, color] of stops) grad.addColorStop(at, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      ct.refresh();
    };

    // Wide soft halo for ground glows and charge convergence.
    radial('glow', 64, [
      [0, 'rgba(255,255,255,0.9)'],
      [0.35, 'rgba(255,255,255,0.45)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    // Small crisp dot for embers and electric sparks.
    radial('dot', 16, [
      [0, 'rgba(255,255,255,1)'],
      [0.6, 'rgba(255,255,255,0.9)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    // Blotchy smoke puff: overlapping soft blobs, uneven silhouette.
    const smoke = this.textures.createCanvas('smoke', 48, 48);
    if (smoke) {
      const ctx = smoke.getContext();
      const blobs: [number, number, number][] = [
        [24, 24, 15],
        [15, 27, 10],
        [33, 26, 11],
        [24, 16, 9],
        [27, 33, 9],
      ];
      for (const [bx, by, br] of blobs) {
        const grad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        grad.addColorStop(0, 'rgba(255,255,255,0.75)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      smoke.refresh();
    }

    // Four-point sparkle star.
    const sparkle = this.textures.createCanvas('sparkle', 32, 32);
    if (sparkle) {
      const ctx = sparkle.getContext();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.quadraticCurveTo(18.5, 13.5, 32, 16);
      ctx.quadraticCurveTo(18.5, 18.5, 16, 32);
      ctx.quadraticCurveTo(13.5, 18.5, 0, 16);
      ctx.quadraticCurveTo(13.5, 13.5, 16, 0);
      ctx.fill();
      sparkle.refresh();
    }

    // Heart silhouette for Ahri's trail.
    const heart = this.textures.createCanvas('heart', 32, 32);
    if (heart) {
      const ctx = heart.getContext();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(16, 28);
      ctx.bezierCurveTo(4, 19, 2, 12, 5.5, 7.5);
      ctx.bezierCurveTo(8.5, 3.5, 14.5, 4.5, 16, 9);
      ctx.bezierCurveTo(17.5, 4.5, 23.5, 3.5, 26.5, 7.5);
      ctx.bezierCurveTo(30, 12, 28, 19, 16, 28);
      ctx.fill();
      heart.refresh();
    }

    // Teardrop flame blob, bright at the base.
    const flame = this.textures.createCanvas('flame', 32, 48);
    if (flame) {
      const ctx = flame.getContext();
      const grad = ctx.createLinearGradient(0, 48, 0, 0);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.bezierCurveTo(24, 14, 27, 24, 24, 34);
      ctx.bezierCurveTo(21, 43, 11, 43, 8, 34);
      ctx.bezierCurveTo(5, 24, 9, 13, 16, 0);
      ctx.fill();
      flame.refresh();
    }

    // Oval chain link, drawn horizontally; rotated in-scene.
    const link = this.textures.createCanvas('chainlink', 24, 14);
    if (link) {
      const ctx = link.getContext();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(12, 7, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      link.refresh();
    }
  }

  private makeCircularToken(key: string, source: HTMLImageElement | HTMLCanvasElement): void {
    const ct = this.textures.createCanvas(key, TOKEN_SIZE, TOKEN_SIZE);
    if (!ct) return;
    const ctx = ct.getContext();
    ctx.save();
    ctx.beginPath();
    ctx.arc(TOKEN_SIZE / 2, TOKEN_SIZE / 2, TOKEN_SIZE / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(source, 0, 0, TOKEN_SIZE, TOKEN_SIZE);
    ctx.restore();
    ct.refresh();
  }

  private makeFallbackToken(key: string, name: string, color: number): void {
    const ct = this.textures.createCanvas(key, TOKEN_SIZE, TOKEN_SIZE);
    if (!ct) return;
    const ctx = ct.getContext();
    const hex = `#${color.toString(16).padStart(6, '0')}`;
    ctx.fillStyle = '#0d1b33';
    ctx.beginPath();
    ctx.arc(TOKEN_SIZE / 2, TOKEN_SIZE / 2, TOKEN_SIZE / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = hex;
    ctx.beginPath();
    ctx.arc(TOKEN_SIZE / 2, TOKEN_SIZE / 2, TOKEN_SIZE / 2 - 6, 0, Math.PI * 2);
    ctx.fill();
    const letters = name.replace(/[^A-Za-z]/g, '');
    const initials = (letters.slice(0, 1) + letters.slice(1, 2)).toUpperCase();
    ctx.fillStyle = '#0a1428';
    ctx.font = 'bold 36px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, TOKEN_SIZE / 2, TOKEN_SIZE / 2 + 2);
    ct.refresh();
  }

  /** Square ability chip with the key letter, used when an icon fails. */
  private makeSpellFallback(key: string, letter: string, color: number): void {
    const ct = this.textures.createCanvas(key, 64, 64);
    if (!ct) return;
    const ctx = ct.getContext();
    ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#c8aa6e';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 60, 60);
    ctx.fillStyle = '#f0e6d2';
    ctx.font = 'bold 32px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 32, 34);
    ct.refresh();
  }
}
