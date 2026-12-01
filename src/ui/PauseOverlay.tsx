import { store } from '../game/store';
import { HexButton } from './HexButton';

export function PauseOverlay() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-hex-deep/70">
      <div className="hex-panel flex w-72 flex-col items-stretch gap-3 px-6 py-6">
        <h2 className="mb-1 text-center font-display text-2xl font-black tracking-[0.3em] text-hex-gold">
          PAUSED
        </h2>
        <HexButton variant="primary" onClick={() => store.resume()}>
          Resume
        </HexButton>
        <HexButton onClick={() => store.restart()}>Restart</HexButton>
        <HexButton onClick={() => store.quitToMenu()}>Quit to menu</HexButton>
      </div>
    </div>
  );
}
