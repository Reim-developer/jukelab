// Synthesized sound effects via WebAudio — no audio files.
// The context is created lazily on the first user gesture.

import type { PingKind } from '@jukelab/game-core';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  /** Create/resume the context. Safe to call on every gesture. */
  unlock(): void {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setValueAtTime(muted ? 0 : 0.5, this.ctx.currentTime);
    }
  }

  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    duration: number,
    volume: number,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + duration);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noise(
    filterType: BiquadFilterType,
    from: number,
    to: number,
    duration: number,
    volume: number,
    q = 1,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(10, to), t0 + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  /** Noise with a slow attack then decay — fire and charge swells. */
  private noiseSwell(
    filterType: BiquadFilterType,
    from: number,
    to: number,
    attack: number,
    duration: number,
    volume: number,
    q = 1,
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(10, to), t0 + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  /** FM metallic ping — hook clanks and chain rattles. */
  private fmPing(freq: number, duration: number, volume: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const carrier = this.ctx.createOscillator();
    const modulator = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const gain = this.ctx.createGain();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, t0);
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(freq * 2.76, t0);
    modGain.gain.setValueAtTime(freq * 1.8, t0);
    modGain.gain.exponentialRampToValueAtTime(1, t0 + duration);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    modulator.connect(modGain).connect(carrier.frequency);
    carrier.connect(gain).connect(this.master);
    carrier.start(t0);
    modulator.start(t0);
    carrier.stop(t0 + duration + 0.02);
    modulator.stop(t0 + duration + 0.02);
  }

  /** Short blip when a cast starts; each skill carries its own pitch. */
  cast(pitch = 700): void {
    this.tone('sine', pitch, pitch * 1.25, 0.09, 0.18);
  }

  /** Per-skill cast sound at wind-up start. */
  castSkill(skillId: string, pitch = 700): void {
    switch (skillId) {
      case 'LuxQ':
        this.tone('sine', pitch, pitch * 1.5, 0.16, 0.14);
        this.tone('triangle', pitch * 2, pitch * 2.5, 0.12, 0.07, 0.05);
        break;
      case 'EzrealQ':
        this.tone('square', pitch * 0.8, pitch * 1.6, 0.08, 0.08);
        break;
      case 'MorganaQ':
        this.tone('sawtooth', 130, 82, 0.3, 0.12);
        this.noiseSwell('lowpass', 300, 900, 0.18, 0.34, 0.12);
        break;
      case 'BlitzcrankQ':
        this.fmPing(320, 0.18, 0.16);
        this.noise('bandpass', 300, 700, 0.12, 0.1, 2);
        break;
      case 'ThreshQ':
        this.tone('sine', pitch, pitch * 0.94, 0.24, 0.12);
        this.tone('sine', pitch * 1.5, pitch * 1.42, 0.2, 0.06, 0.04);
        this.fmPing(520, 0.14, 0.08, 0.06);
        break;
      case 'XerathW':
        this.tone('sawtooth', 90, 340, 0.4, 0.07);
        this.noiseSwell('highpass', 2000, 6000, 0.3, 0.45, 0.05);
        break;
      case 'BrandW':
        this.noiseSwell('lowpass', 240, 1400, 0.2, 0.4, 0.16);
        break;
      case 'AhriQ':
        this.tone('sine', pitch, pitch * 1.33, 0.14, 0.12);
        this.tone('sine', pitch * 2, pitch * 2.2, 0.1, 0.05, 0.05);
        break;
      default:
        this.cast(pitch);
    }
  }

  /** Per-skill projectile launch sound. */
  whooshSkill(skillId: string): void {
    switch (skillId) {
      case 'LuxQ':
        this.noise('bandpass', 900, 2600, 0.24, 0.18, 2);
        this.tone('sine', 1200, 700, 0.2, 0.06);
        break;
      case 'EzrealQ':
        this.noise('bandpass', 1400, 3400, 0.12, 0.2, 3);
        break;
      case 'MorganaQ':
        this.noise('lowpass', 700, 180, 0.4, 0.2);
        break;
      case 'BlitzcrankQ':
        this.fmPing(420, 0.12, 0.14);
        this.noise('bandpass', 500, 1500, 0.16, 0.16, 2);
        break;
      case 'ThreshQ':
        this.noise('bandpass', 700, 2000, 0.2, 0.16, 2);
        this.fmPing(640, 0.1, 0.07);
        break;
      case 'AhriQ':
        this.noise('bandpass', 800, 1800, 0.2, 0.14, 2);
        break;
      default:
        this.whoosh();
    }
  }

  /** Electric zap for Xerath's detonation. */
  zap(): void {
    this.tone('sawtooth', 1500, 180, 0.16, 0.2);
    this.noise('highpass', 3500, 7000, 0.1, 0.16);
    this.noise('highpass', 5000, 8000, 0.05, 0.1, 1, 0.05);
    this.tone('sine', 120, 45, 0.2, 0.24);
  }

  /** Fire pillar eruption for Brand's detonation. */
  fireBlast(): void {
    this.noiseSwell('lowpass', 300, 2600, 0.05, 0.5, 0.3);
    this.tone('sine', 140, 48, 0.3, 0.26);
    this.noise('highpass', 2500, 5000, 0.05, 0.07, 1, 0.09);
    this.noise('highpass', 3000, 5500, 0.05, 0.06, 1, 0.17);
    this.noise('highpass', 2200, 4500, 0.05, 0.05, 1, 0.26);
  }

  /** Metallic clank when a hook grabs. */
  clank(): void {
    this.fmPing(480, 0.2, 0.2);
    this.fmPing(720, 0.12, 0.1, 0.03);
    this.noise('highpass', 2500, 4500, 0.05, 0.08);
  }

  /** Short chain tug during Thresh's two-step drag. */
  tug(): void {
    this.fmPing(380, 0.12, 0.13);
    this.noise('bandpass', 600, 1200, 0.08, 0.08, 2);
  }

  /** Chime when a root lands: bright for Lux, dark for Morgana. */
  rootChime(kind: 'lux' | 'morgana'): void {
    if (kind === 'lux') {
      this.tone('sine', 1568, 1568, 0.22, 0.16);
      this.tone('sine', 2093, 2093, 0.28, 0.12, 0.06);
      this.noise('highpass', 4000, 6000, 0.08, 0.05);
    } else {
      this.tone('triangle', 392, 392, 0.24, 0.16);
      this.tone('triangle', 311, 311, 0.3, 0.13, 0.07);
      this.noise('lowpass', 900, 300, 0.16, 0.08);
    }
  }

  /** Rising chime as Ahri's orb turns back. */
  ahriReturn(): void {
    this.tone('sine', 988, 1318, 0.14, 0.14);
    this.tone('sine', 1568, 1760, 0.16, 0.1, 0.07);
  }

  /** Metallic clink when a root lands. */
  root(): void {
    this.tone('square', 1800, 900, 0.08, 0.1);
    this.tone('square', 2400, 1200, 0.06, 0.07, 0.03);
    this.noise('highpass', 3000, 5000, 0.06, 0.08);
  }

  /** Rising sweep while a hook drags the player. */
  pull(): void {
    this.tone('sawtooth', 200, 700, 0.25, 0.1);
    this.noise('bandpass', 400, 1600, 0.25, 0.14, 2);
  }

  /** Ground blast for AoE skills. */
  blast(): void {
    this.noise('lowpass', 2400, 200, 0.3, 0.32);
    this.tone('sine', 160, 50, 0.25, 0.28);
  }

  /** Projectile launch whoosh. */
  whoosh(): void {
    this.noise('bandpass', 500, 1900, 0.22, 0.22, 2);
  }

  /** Low thud when the player is hit. */
  hit(): void {
    this.tone('sine', 140, 45, 0.22, 0.5);
    this.noise('lowpass', 900, 200, 0.18, 0.3);
  }

  /** Bright pop for Flash. */
  flash(): void {
    this.tone('sine', 880, 1500, 0.12, 0.25);
    this.noise('highpass', 2000, 4000, 0.08, 0.12);
  }

  /** Two-note ding for a juke. */
  juke(): void {
    this.tone('sine', 1318, 1318, 0.09, 0.22);
    this.tone('sine', 1760, 1760, 0.14, 0.22, 0.07);
  }

  /**
   * LoL-style ping sounds, one voice per ping kind. Burst pings (the
   * "?" spam) rise slightly in pitch with each repetition; volumes
   * stay modest so pings distract without drowning cast cues.
   */
  ping(kind: PingKind, burstIndex = 0): void {
    const lift = 1 + burstIndex * 0.06;
    switch (kind) {
      case 'missing':
        // Two-tone blip: the iconic "?" question.
        this.tone('sine', 880 * lift, 880 * lift, 0.07, 0.16);
        this.tone('sine', 1318 * lift, 1318 * lift, 0.11, 0.16, 0.07);
        break;
      case 'danger':
        // Sharp double beep.
        this.tone('square', 1568, 1568, 0.06, 0.12);
        this.tone('square', 1568, 1568, 0.09, 0.12, 0.09);
        break;
      case 'onmyway':
        // Rising chirp.
        this.tone('sine', 659, 988, 0.13, 0.14);
        break;
      case 'assist':
        // Short horn-ish chord.
        this.tone('triangle', 523, 523, 0.16, 0.13);
        this.tone('triangle', 659, 659, 0.16, 0.1, 0.02);
        break;
      case 'retreat':
        // Urgent triple beep.
        this.tone('square', 1175, 1175, 0.05, 0.11);
        this.tone('square', 1175, 1175, 0.05, 0.11, 0.08);
        this.tone('square', 1175, 1175, 0.08, 0.11, 0.16);
        break;
    }
  }

  gameOver(): void {
    [392, 330, 262, 196].forEach((f, i) => this.tone('triangle', f, f, 0.28, 0.3, i * 0.18));
  }

  click(): void {
    this.tone('sine', 820, 820, 0.05, 0.15);
  }
}

export const audio = new AudioEngine();
