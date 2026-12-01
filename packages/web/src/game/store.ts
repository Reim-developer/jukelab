import { useSyncExternalStore } from 'react';
import { FLASH_COOLDOWN, MAX_HP } from './config';
import {
  AMBU_MAX_HP,
  type ChampionId,
  type DifficultyId,
  type GameModeId,
  type GameStats,
  type HudState,
} from '@jukelab/game-core';

/** Screen state machine: menu | playing | paused | gameover. */
export type Phase = 'menu' | 'playing' | 'paused' | 'gameover';
import { FALLBACK_SPELL_IDS, FALLBACK_VERSION, type SpellIds } from '@/game/assets/ddragon';
import { audio } from '@/game/audio/synth';

// Typed bridge between React (UI) and Phaser (gameplay).
// Phaser writes HUD state here; React renders it. React sends commands
// through the controller the Phaser side registers. HUD writes are
// change-detected so React only re-renders when a displayed value moves.

export interface GameController {
  start(championId: ChampionId, difficulty: DifficultyId, mode: GameModeId): void;
  pause(): void;
  resume(): void;
  quitToMenu(): void;
}

const BEST_KEY = 'jukelab_best';
const MODE_KEY = 'jukelab_mode';

/** Best scores are tracked per mode; Trainer keeps its original key. */
function bestKeyFor(mode: GameModeId): string {
  return mode === 'ambush' ? `${BEST_KEY}_ambush` : BEST_KEY;
}

function loadMode(): GameModeId {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'ambush' ? 'ambush' : 'trainer';
  } catch {
    return 'trainer';
  }
}

function initialHud(mode: GameModeId): HudState {
  const maxHp = mode === 'ambush' ? AMBU_MAX_HP : MAX_HP;
  return {
    hp: maxHp,
    maxHp,
    flashCdRemaining: 0,
    flashCdTotal: FLASH_COOLDOWN,
    elapsedMs: 0,
    score: 0,
    jukes: 0,
    avgReactionMs: null,
    tier: 0,
  };
}

class GameStore {
  phase: Phase = 'menu';
  championId: ChampionId = 'Ezreal';
  difficulty: DifficultyId = 'normal';
  mode: GameModeId = loadMode();
  hud: HudState = initialHud(this.mode);
  stats: GameStats | null = null;
  bestScore: number | null = null;
  isNewBest = false;
  ddragonVersion: string = FALLBACK_VERSION;
  spellIds: Record<string, SpellIds> = FALLBACK_SPELL_IDS;
  phaserReady = false;
  muted = false;

  private listeners = new Set<() => void>();
  private version = 0;
  private controller: GameController | null = null;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  registerController(controller: GameController): void {
    this.controller = controller;
  }

  setPhaserReady(ready: boolean): void {
    if (this.phaserReady !== ready) {
      this.phaserReady = ready;
      this.emit();
    }
  }

  setDdragonVersion(version: string): void {
    if (this.ddragonVersion !== version) {
      this.ddragonVersion = version;
      this.emit();
    }
  }

  setSpellIds(spellIds: Record<string, SpellIds>): void {
    this.spellIds = spellIds;
    this.emit();
  }

  setSelection(championId: ChampionId, difficulty: DifficultyId): void {
    if (this.championId !== championId || this.difficulty !== difficulty) {
      this.championId = championId;
      this.difficulty = difficulty;
      this.emit();
    }
  }

  setMode(mode: GameModeId): void {
    if (this.mode === mode) return;
    this.mode = mode;
    try {
      window.localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Storage unavailable — the choice still applies to this session.
    }
    this.resetHud();
    this.emit();
  }

  setHud(patch: Partial<HudState>): void {
    let changed = false;
    (Object.keys(patch) as (keyof HudState)[]).forEach((key) => {
      const value = patch[key];
      if (value !== undefined && this.hud[key] !== value) {
        // HudState fields are all numbers or null; assign via a widened view.
        (this.hud as unknown as Record<string, number | null>)[key] = value;
        changed = true;
      }
    });
    if (changed) this.emit();
  }

  resetHud(): void {
    this.hud = initialHud(this.mode);
    this.emit();
  }

  private setPhase(phase: Phase): void {
    if (this.phase !== phase) {
      this.phase = phase;
      this.emit();
    }
  }

  endRun(stats: GameStats): void {
    this.stats = stats;
    const bestKey = bestKeyFor(stats.mode);
    let best: number | null = null;
    try {
      const raw = window.localStorage.getItem(bestKey);
      best = raw === null ? null : Number(raw);
      if (best !== null && !Number.isFinite(best)) best = null;
    } catch {
      best = null;
    }
    this.isNewBest = best === null || stats.score > best;
    if (this.isNewBest) {
      best = stats.score;
      try {
        window.localStorage.setItem(bestKey, String(stats.score));
      } catch {
        // Storage unavailable (private mode etc.) — best stays in memory.
      }
    }
    this.bestScore = best;
    this.setPhase('gameover');
  }

  // ---- Commands (called from React buttons and Phaser key handlers) ----

  start(): void {
    audio.unlock();
    this.resetHud();
    this.stats = null;
    this.isNewBest = false;
    this.controller?.start(this.championId, this.difficulty, this.mode);
    this.setPhase('playing');
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.controller?.pause();
    this.setPhase('paused');
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.controller?.resume();
    this.setPhase('playing');
  }

  togglePause(): void {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  restart(): void {
    this.start();
  }

  quitToMenu(): void {
    this.controller?.quitToMenu();
    this.setPhase('menu');
  }

  toggleMute(): void {
    this.muted = !this.muted;
    audio.setMuted(this.muted);
    this.emit();
  }
}

export const store = new GameStore();

/** Re-render the calling component whenever any store field changes. */
export function useStore(): GameStore {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
