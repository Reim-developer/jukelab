import { useEffect, useRef } from 'react';
import { PhaserGame } from '@/game/PhaserGame';
import { getDdragonVersion } from '@/game/assets/ddragon';
import { store, useStore } from '@/game/store';
import { audio } from '@/game/audio/synth';
import { ChampionSelect } from '@/ui/ChampionSelect';
import { GameOverScreen } from '@/ui/GameOverScreen';
import { Hud } from '@/ui/Hud';
import { PauseOverlay } from '@/ui/PauseOverlay';

// Screen state machine: menu | playing | paused | gameover (in the store).
// The Phaser canvas stays mounted underneath every screen; React overlays
// render on top of it.

function GameCanvas() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<PhaserGame | null>(null);

  useEffect(() => {
    if (!mountRef.current) return;
    const game = new PhaserGame();
    gameRef.current = game;
    game.create(mountRef.current);
    return () => {
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  return <div ref={mountRef} className="absolute inset-0" />;
}

export default function App() {
  useStore();
  const { phase } = store;

  useEffect(() => {
    void getDdragonVersion().then((v) => store.setDdragonVersion(v));
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-hex-deep px-4 py-6 font-body text-hex-goldbright">
      <div className="relative aspect-video w-full max-w-[1280px] overflow-hidden border border-hex-gold/50 shadow-[0_0_40px_rgba(0,0,0,0.6)]">
        <GameCanvas />
        {phase === 'menu' && <ChampionSelect />}
        {(phase === 'playing' || phase === 'paused') && <Hud />}
        {phase === 'paused' && <PauseOverlay />}
        {phase === 'gameover' && <GameOverScreen />}
      </div>
      <p className="mt-3 text-center text-[11px] tracking-[0.2em] text-hex-goldbright/40 uppercase">
        Jukelab — a free fan-made dodge trainer
      </p>
    </main>
  );
}
