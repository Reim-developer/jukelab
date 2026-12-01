import { useState } from 'react';
import { SKILLS, championById, type SkillDef } from '@jukelab/game-core';
import { spellIconUrl, splashUrl } from '@/game/assets/ddragon';
import { store, useStore } from '@/game/store';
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

/** One "damage taken" line (Ambush): ability icon, skill label, damage. */
function DamageRow({ skill, damage, count }: { skill: SkillDef; damage: number; count: number }) {
  const [imgFailed, setImgFailed] = useState(false);
  const spellId = store.spellIds[skill.championId]?.[skill.key === 'W' ? 'W' : 'Q'];
  const champ = championById(skill.championId);
  const chipColor = `#${champ.color.toString(16).padStart(6, '0')}`;

  return (
    <div className="flex items-center justify-end gap-2 py-0.5">
      {spellId && !imgFailed ? (
        <img
          src={spellIconUrl(store.ddragonVersion, spellId)}
          alt={skill.display}
          className="h-5 w-5 border border-hex-gold/40 object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span
          className="flex h-5 w-5 items-center justify-center border border-hex-gold/40 text-[10px] font-bold text-hex-deep"
          style={{ backgroundColor: chipColor }}
        >
          {skill.key}
        </span>
      )}
      <span className="text-xs text-hex-goldbright/70">
        {skill.display} <span className="text-hex-red">−{damage}</span>
        {count > 1 && <span className="text-hex-goldbright/50"> (×{count})</span>}
      </span>
    </div>
  );
}

/** One "hits taken" line: ability icon, skill label, count. */
function HitRow({ skill, count }: { skill: SkillDef; count: number }) {
  const [imgFailed, setImgFailed] = useState(false);
  const spellId = store.spellIds[skill.championId]?.[skill.key === 'W' ? 'W' : 'Q'];
  const champ = championById(skill.championId);
  const chipColor = `#${champ.color.toString(16).padStart(6, '0')}`;

  return (
    <div className="flex items-center justify-end gap-2 py-0.5">
      {spellId && !imgFailed ? (
        <img
          src={spellIconUrl(store.ddragonVersion, spellId)}
          alt={skill.display}
          className="h-5 w-5 border border-hex-gold/40 object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span
          className="flex h-5 w-5 items-center justify-center border border-hex-gold/40 text-[10px] font-bold text-hex-deep"
          style={{ backgroundColor: chipColor }}
        >
          {skill.key}
        </span>
      )}
      <span className="text-xs text-hex-goldbright/70">
        {skill.display} <span className="text-hex-goldbright">×{count}</span>
      </span>
    </div>
  );
}

export function GameOverScreen() {
  useStore();
  const stats = store.stats;
  const [splashFailed, setSplashFailed] = useState(false);
  if (!stats) return null;

  const ambush = stats.mode === 'ambush';
  const hitRows = Object.entries(stats.hitsBySkill)
    .sort((a, b) => b[1] - a[1])
    .map(([display, n]) => {
      const skill = Object.values(SKILLS).find((s) => s?.display === display);
      return skill ? { skill, n } : null;
    })
    .filter((r): r is { skill: SkillDef; n: number } => r !== null);

  const damageRows = Object.entries(stats.damageBySkill ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([display, damage]) => {
      const skill = Object.values(SKILLS).find((s) => s?.display === display);
      return skill ? { skill, damage, n: stats.hitsBySkill[display] ?? 0 } : null;
    })
    .filter((r): r is { skill: SkillDef; damage: number; n: number } => r !== null);
  const totalDamage = damageRows.reduce((sum, r) => sum + r.damage, 0);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#050b18]/90">
      {stats.topHitter && !splashFailed && (
        <img
          src={splashUrl(stats.topHitter)}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-25 blur-[1px]"
          onError={() => setSplashFailed(true)}
        />
      )}
      <div className="relative flex h-full items-center justify-center">
        <div className="hex-panel flex w-[26rem] flex-col px-7 py-6">
          <h2 className="text-center font-display text-3xl font-black tracking-[0.3em] text-hex-red">
            DEFEAT
          </h2>
          <p className="mt-1 mb-4 text-center text-[11px] font-semibold tracking-[0.3em] text-hex-gold/70 uppercase">
            {store.championId} · {ambush ? 'Ambush' : 'Trainer'} · {store.difficulty}
          </p>

          <Row label="Survival" value={formatTime(stats.survivalMs)} />
          <Row label="Score" value={String(stats.score)} accent />
          <Row label="Jukes" value={String(stats.jukes)} />
          <Row label="Clean dodges" value={String(stats.dodges)} />
          {ambush ? (
            <>
              <Row label="Damage taken" value={String(totalDamage)} />
              {damageRows.map(({ skill, damage, n }) => (
                <DamageRow key={skill.id} skill={skill} damage={damage} count={n} />
              ))}
            </>
          ) : (
            <>
              <Row label="Hits taken" value={String(stats.hits)} />
              {hitRows.map(({ skill, n }) => (
                <HitRow key={skill.id} skill={skill} count={n} />
              ))}
            </>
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
    </div>
  );
}
