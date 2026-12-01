import Phaser from 'phaser';
import { ALL_CHAMPIONS, VIEW_H, VIEW_W } from './config';
import { championIconUrl, flashIconUrl, getDdragonVersion } from './ddragon';
import { store } from './store';

// Loads champion icons from Data Dragon and bakes them into circular
// token textures. Any icon that fails to load (offline, CDN hiccup)
// falls back to a generated initials token so the game always runs.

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

    for (const champ of ALL_CHAMPIONS) {
      this.load.image(`raw-${champ.id}`, championIconUrl(version, champ.id));
    }
    this.load.image('raw-flash', flashIconUrl(version));

    this.load.once('complete', () => {
      this.buildTextures();
      label.destroy();
      store.setPhaserReady(true);
      this.scene.start('Arena');
    });
    this.load.start();
  }

  private buildTextures(): void {
    for (const champ of ALL_CHAMPIONS) {
      const key = `champ-${champ.id}`;
      const raw = `raw-${champ.id}`;
      const source = this.textures.exists(raw)
        ? this.textures.get(raw).getSourceImage()
        : null;
      if (source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) {
        this.makeCircularToken(key, source);
      } else {
        this.makeFallbackToken(key, champ.name, champ.color);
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
      const ct = this.textures.createCanvas('flash', 64, 64);
      if (ct) {
        const ctx = ct.getContext();
        ctx.fillStyle = '#1b2a4a';
        ctx.fillRect(0, 0, 64, 64);
        ctx.strokeStyle = '#c8aa6e';
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, 60, 60);
        ctx.fillStyle = '#f0e6d2';
        ctx.font = 'bold 34px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('F', 32, 34);
        ct.refresh();
      }
    }

    // Soft round particle sprite used for projectile glows and trails.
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
      grad.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      vignette.refresh();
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
}
