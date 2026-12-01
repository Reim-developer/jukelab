import { useState } from 'react';
import { flashIconUrl } from '@/game/assets/ddragon';
import { store, useStore } from '@/game/store';

// In-game HUD overlay. Pointer events pass through to the canvas except
// on the small buttons. The Flash slot shows a radial cooldown sweep.

function formatTime(ms: number): string {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function HpBar() {
  const { hp, maxHp } = store.hud;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold tracking-[0.3em] text-hex-gold/90 uppercase">
        Health
      </span>
      <div className="flex gap-[3px]">
        {Array.from({ length: maxHp }, (_, i) => (
          <div
            key={i}
            className={`h-4 w-9 border ${
              i < hp
                ? 'border-[#0d3d1e] bg-gradient-to-b from-[#2ecc71] to-[#1e9e4a]'
                : 'border-[#3d0d14] bg-[#2a0f16]'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function FlashSlot() {
  const { flashCdRemaining, flashCdTotal } = store.hud;
  const [imgFailed, setImgFailed] = useState(false);
  const ready = flashCdRemaining <= 0;
  const pct = ready ? 0 : (flashCdRemaining / flashCdTotal) * 100;

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`relative h-14 w-14 overflow-hidden border-2 ${
          ready ? 'border-hex-gold shadow-[0_0_14px_rgba(200,170,110,0.45)]' : 'border-hex-gold/40'
        }`}
      >
        {imgFailed ? (
          <div className="flex h-full w-full items-center justify-center bg-[#1b2a4a] font-display text-xl font-bold text-hex-goldbright">
            F
          </div>
        ) : (
          <img
            src={flashIconUrl(store.ddragonVersion)}
            alt="Flash"
            className="h-full w-full object-cover"
            onError={() => setImgFailed(true)}
          />
        )}
        {!ready && (
          <div
            className="absolute inset-0"
            style={{
              background: `conic-gradient(from -90deg, rgba(4,8,18,0.82) ${pct}%, transparent ${pct}%)`,
            }}
          />
        )}
        {!ready && (
          <span className="absolute inset-0 flex items-center justify-center font-display text-base font-bold text-hex-goldbright drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
            {Math.ceil(flashCdRemaining)}
          </span>
        )}
        <span className="absolute right-0 bottom-0 bg-black/70 px-1 text-[10px] font-bold text-hex-goldbright">
          F
        </span>
      </div>
      <span
        className={`text-[10px] font-semibold tracking-[0.24em] uppercase ${
          ready ? 'text-hex-teal' : 'text-hex-gold/70'
        }`}
      >
        {ready ? 'Flash ready' : 'Flash'}
      </span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center">
      <span className="text-[10px] font-semibold tracking-[0.28em] text-hex-gold/80 uppercase">
        {label}
      </span>
      <span className="font-display text-lg font-bold text-hex-goldbright">{value}</span>
    </div>
  );
}

export function Hud() {
  useStore();
  const { hud } = store;

  return (
    <div className="pointer-events-none absolute inset-0">
      {/* Top bar */}
      <div className="absolute top-0 right-0 left-0 flex items-start justify-between px-4 pt-3">
        <div className="flex gap-6">
          <Stat label="Time" value={formatTime(hud.elapsedMs)} />
          <Stat label="Tier" value={String(hud.tier + 1)} />
        </div>
        <div className="flex gap-6">
          <Stat label="Score" value={String(hud.score)} />
          <Stat label="Jukes" value={String(hud.jukes)} />
          <Stat
            label="Avg reaction"
            value={hud.avgReactionMs === null ? '—' : `${hud.avgReactionMs} ms`}
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => store.toggleMute()}
            className="pointer-events-auto cursor-pointer border border-hex-gold/40 bg-hex-panel/80 px-2.5 py-1.5 text-xs font-semibold text-hex-gold hover:border-hex-gold"
            title="Toggle sound (M)"
          >
            {store.muted ? 'Unmute' : 'Mute'}
          </button>
          <button
            type="button"
            onClick={() => store.togglePause()}
            className="pointer-events-auto cursor-pointer border border-hex-gold/40 bg-hex-panel/80 px-2.5 py-1.5 text-xs font-semibold text-hex-gold hover:border-hex-gold"
            title="Pause (Esc)"
          >
            Pause
          </button>
        </div>
      </div>

      {/* Bottom: HP left, ability bar center */}
      <div className="absolute right-0 bottom-0 left-0 flex items-end justify-between px-4 pb-3">
        <HpBar />
        <div className="flex items-end gap-3 border border-hex-gold/30 bg-hex-deep/70 px-3 py-2">
          <FlashSlot />
          <div className="flex flex-col items-center gap-1 pb-1">
            <span className="border border-hex-gold/25 bg-hex-panel/70 px-2 py-1 text-[10px] font-bold tracking-widest text-hex-gold/80 uppercase">
              Space
            </span>
            <span className="text-[10px] font-semibold tracking-[0.24em] text-hex-gold/70 uppercase">
              Stop
            </span>
          </div>
        </div>
        <div className="w-36 text-right text-[10px] leading-relaxed text-hex-goldbright/50">
          Right-click move · F Flash
        </div>
      </div>
    </div>
  );
}
