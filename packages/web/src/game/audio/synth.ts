// Synthesized sound effects via WebAudio — no audio files.
// The context is created lazily on the first user gesture.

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
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  /** Short blip when a cast starts; each skill carries its own pitch. */
  cast(pitch = 700): void {
    this.tone('sine', pitch, pitch * 1.25, 0.09, 0.18);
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

  gameOver(): void {
    [392, 330, 262, 196].forEach((f, i) => this.tone('triangle', f, f, 0.28, 0.3, i * 0.18));
  }

  click(): void {
    this.tone('sine', 820, 820, 0.05, 0.15);
  }
}

export const audio = new AudioEngine();
