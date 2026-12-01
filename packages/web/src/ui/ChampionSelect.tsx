import { useState } from 'react';
import {
  DIFFICULTIES,
  PLAYER_CHAMPIONS,
  type ChampionId,
  type DifficultyId,
  type GameModeId,
} from '@jukelab/game-core';
import { championIconUrl, splashUrl } from '@/game/assets/ddragon';
import { store, useStore } from '@/game/store';
import { HexButton } from './HexButton';

// Menu screen: title, champion select, difficulty, controls, disclaimer.
// The selected champion's splash art backs the menu (dimmed and
// blurred, cross-fading on switch); the panel itself is solid so no
// canvas content shows through the text. Icons and splash load from
// Data Dragon with initials/gradient fallbacks when offline.

function ChampionTile({ id, name }: { id: ChampionId; name: string }) {
  useStore();
  const [imgFailed, setImgFailed] = useState(false);
  const selected = store.championId === id;
  const champ = PLAYER_CHAMPIONS.find((c) => c.id === id);
  const fallbackColor = champ ? `#${champ.color.toString(16).padStart(6, '0')}` : '#c8aa6e';
  const letters = name.replace(/[^A-Za-z]/g, '');
  const initials = (letters.slice(0, 1) + letters.slice(1, 2)).toUpperCase();

  return (
    <button
      type="button"
      onClick={() => store.setSelection(id, store.difficulty)}
      className={`group flex w-28 cursor-pointer flex-col items-center gap-2 border px-3 py-3 transition-all duration-150 ${
        selected
          ? 'border-hex-gold bg-[#16294d] shadow-[0_0_20px_rgba(200,170,110,0.35)]'
          : 'border-hex-gold/30 bg-hex-panel/70 hover:border-hex-gold/70 hover:shadow-[0_0_14px_rgba(200,170,110,0.2)]'
      }`}
    >
      <span className="relative block h-16 w-16">
        {imgFailed ? (
          <span
            className="flex h-16 w-16 items-center justify-center rounded-full font-display text-xl font-bold text-hex-deep"
            style={{ backgroundColor: fallbackColor }}
          >
            {initials}
          </span>
        ) : (
          <img
            src={championIconUrl(store.ddragonVersion, id)}
            alt={name}
            className="h-16 w-16 rounded-full object-cover"
            onError={() => setImgFailed(true)}
          />
        )}
        {selected && (
          <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-hex-gold text-[11px] font-bold text-hex-deep">
            ✓
          </span>
        )}
      </span>
      <span
        className={`font-display text-sm font-bold tracking-wider ${
          selected ? 'text-hex-goldbright' : 'text-hex-gold'
        }`}
      >
        {name}
      </span>
    </button>
  );
}

const MODES: { id: GameModeId; label: string; blurb: string }[] = [
  { id: 'trainer', label: 'Trainer', blurb: 'Structured ramp · 5 HP · Flash ready' },
  { id: 'ambush', label: 'Ambush', blurb: 'Random ganks · 100 HP · no Flash · pings' },
];

export function ChampionSelect() {
  useStore();
  const difficulties = Object.values(DIFFICULTIES);
  const [failedSplash, setFailedSplash] = useState<string | null>(null);
  const showSplash = failedSplash !== store.championId;

  return (
    <div className="absolute inset-0 overflow-hidden bg-hex-deep">
      {showSplash && (
        <img
          key={store.championId}
          src={splashUrl(store.championId)}
          alt=""
          className="splash-fade absolute inset-0 h-full w-full object-cover blur-[2px]"
          onError={() => setFailedSplash(store.championId)}
        />
      )}
      <div className="absolute inset-0 bg-hex-deep/55" />
      <div className="relative flex h-full items-center justify-center px-4">
        <div className="hex-panel flex max-h-full flex-col items-center gap-4 overflow-y-auto px-10 py-5">
          <div className="text-center">
            <h1 className="font-display text-5xl font-black tracking-[0.22em] text-hex-gold drop-shadow-[0_2px_10px_rgba(200,170,110,0.35)]">
              JUKELAB
            </h1>
            <p className="mt-1 text-xs font-semibold tracking-[0.42em] text-hex-goldbright/80 uppercase">
              Skillshot Dodge Trainer
            </p>
          </div>

          <div>
            <p className="mb-2 text-center text-[11px] font-semibold tracking-[0.3em] text-hex-gold/80 uppercase">
              Choose your champion
            </p>
            <div className="flex gap-3">
              {PLAYER_CHAMPIONS.map((c) => (
                <ChampionTile key={c.id} id={c.id} name={c.name} />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-center text-[11px] font-semibold tracking-[0.3em] text-hex-gold/80 uppercase">
              Mode
            </p>
            <div className="flex gap-3">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => store.setMode(m.id)}
                  className={`cursor-pointer border px-6 py-2 font-display text-sm font-bold tracking-[0.18em] uppercase transition-all duration-150 ${
                    store.mode === m.id
                      ? 'border-hex-gold bg-[#1e3a5f] text-hex-goldbright shadow-[0_0_16px_rgba(200,170,110,0.3)]'
                      : 'border-hex-gold/30 bg-hex-panel/70 text-hex-gold hover:border-hex-gold/70'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-center text-xs text-hex-goldbright/70">
              {MODES.find((m) => m.id === store.mode)?.blurb}
            </p>
          </div>

          <div>
            <p className="mb-2 text-center text-[11px] font-semibold tracking-[0.3em] text-hex-gold/80 uppercase">
              Difficulty
            </p>
            <div className="flex gap-3">
              {difficulties.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => store.setSelection(store.championId, d.id as DifficultyId)}
                  className={`cursor-pointer border px-6 py-2 font-display text-sm font-bold tracking-[0.18em] uppercase transition-all duration-150 ${
                    store.difficulty === d.id
                      ? 'border-hex-gold bg-[#1e3a5f] text-hex-goldbright shadow-[0_0_16px_rgba(200,170,110,0.3)]'
                      : 'border-hex-gold/30 bg-hex-panel/70 text-hex-gold hover:border-hex-gold/70'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <HexButton
            variant="primary"
            className="px-14 py-3 text-base"
            disabled={!store.phaserReady}
            onClick={() => store.start()}
          >
            {store.phaserReady ? 'Play' : 'Loading…'}
          </HexButton>

          <p className="text-center text-xs leading-relaxed text-hex-goldbright/70">
            Right-click to move (hold to steer) · Left-click also moves ·{' '}
            {store.mode === 'ambush' ? (
              <>No Flash — dodge with movement · </>
            ) : (
              <>
                <span className="text-hex-goldbright">F</span> Flash (300s cooldown) ·{' '}
              </>
            )}
            <span className="text-hex-goldbright">Space</span> stop ·{' '}
            <span className="text-hex-goldbright">Esc</span> pause ·{' '}
            <span className="text-hex-goldbright">M</span> mute
          </p>

          <p className="max-w-xl text-center text-[10px] leading-relaxed text-hex-goldbright/40">
            jukelab isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot
            Games or anyone officially involved in producing or managing Riot Games properties. Riot
            Games, and all associated properties are trademarks or registered trademarks of Riot
            Games, Inc.
          </p>
        </div>
      </div>
    </div>
  );
}
