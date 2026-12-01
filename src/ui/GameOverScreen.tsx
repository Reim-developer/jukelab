import { store, useStore } from '../game/store';
import { HexButton } from './HexButton';

function formatTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between border-b border-hex-gold/15 py-1.5 last:border-b-0">
      <span className="text-[11px] font-semibold tracking-[0.24em] text-hex-gold/80 uppercase">
        {label}
      </span>
      <span
        className={`font-display text-base font-bold ${accent ? 'text-hex-teal' : 'text-hex-goldbright'}`}
      >
        {value}
      </span>
    </div>
  );
}

export function GameOverScreen() {
  useStore();
  const stats = store.stats;
  if (!stats) return null;

  const hitBreakdown = Object.entries(stats.hitsByCaster)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${name} ×${n}`)
    .join(' · ');

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-hex-deep/72">
      <div className="hex-panel flex w-[26rem] flex-col px-7 py-6">
        <h2 className="text-center font-display text-3xl font-black tracking-[0.3em] text-hex-red">
          DEFEAT
        </h2>
        <p className="mt-1 mb-4 text-center text-[11px] font-semibold tracking-[0.3em] text-hex-gold/70 uppercase">
          {store.championId} · {store.difficulty}
        </p>

        <Row label="Survival" value={formatTime(stats.survivalMs)} />
        <Row label="Score" value={String(stats.score)} accent />
        <Row label="Jukes" value={String(stats.jukes)} />
        <Row label="Clean dodges" value={String(stats.dodges)} />
        <Row label="Hits taken" value={String(stats.hits)} />
        {hitBreakdown && (
          <p className="py-1 text-right text-xs text-hex-goldbright/60">{hitBreakdown}</p>
        )}
        <Row
          label="Avg reaction"
          value={stats.avgReactionMs === null ? '—' : `${stats.avgReactionMs} ms`}
        />
        <Row
          label="Best reaction"
          value={stats.bestReactionMs === null ? '—' : `${stats.bestReactionMs} ms`}
        />
        <Row
          label="Best score"
          value={store.bestScore === null ? '—' : String(store.bestScore)}
          accent={store.isNewBest}
        />
        {store.isNewBest && (
          <p className="mt-1 text-center text-xs font-bold tracking-[0.24em] text-hex-teal uppercase">
            New best!
          </p>
        )}

        <div className="mt-5 flex justify-center gap-3">
          <HexButton variant="primary" onClick={() => store.restart()}>
            Play again
          </HexButton>
          <HexButton onClick={() => store.quitToMenu()}>Menu</HexButton>
        </div>
      </div>
    </div>
  );
}
