import Phaser from 'phaser';
import { VIEW_H, VIEW_W } from './config';
import { BootScene } from '@/game/scenes/BootScene';
import { ArenaScene } from '@/game/scenes/ArenaScene';
import { store } from './store';

// Owns the single Phaser.Game instance. React mounts this into a div;
// create() is idempotent and destroy() tears everything down so React
// remounts (including StrictMode double effects) never stack instances.

export class PhaserGame {
  private game: Phaser.Game | null = null;

  create(parent: HTMLElement): void {
    if (this.game) return;
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      width: VIEW_W,
      height: VIEW_H,
      parent,
      backgroundColor: '#0a1428',
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      loader: {
        crossOrigin: 'anonymous',
      },
      scene: [BootScene, ArenaScene],
    });
  }

  destroy(): void {
    if (!this.game) return;
    this.game.destroy(true);
    this.game = null;
    store.setPhaserReady(false);
  }
}
