export type SoundCue = 'engine' | 'ratchet' | 'spark' | 'pump' | 'fuel' | 'crunch' | 'dump' | 'roller' | 'crane-winch' | 'crane-bounce' | 'plow' | 'nugget' | 'rock-thud' | 'fanfare' | 'parade' | 'click';
type AudioContextCtor = new () => AudioContext;

/** Procedural-only sound layer. Call unlock() from a pointer/key gesture before playback. */
export class SoundEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private paradeTimer: ReturnType<typeof setInterval> | null = null;
  private muted = false;
  private disposed = false;
  constructor(muted = false) { this.muted = muted; }
  get isMuted(): boolean { return this.muted; }
  get isUnlocked(): boolean { return !!this.context && this.context.state !== 'closed'; }

  /** Safe to call from user-gesture handlers; unsupported/headless environments stay silent. */
  async unlock(): Promise<boolean> {
    if (this.disposed) return false;
    const root = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextCtor };
    const Ctor = root.AudioContext ?? root.webkitAudioContext;
    if (!Ctor) return false;
    try {
      if (!this.context) {
        this.context = new Ctor(); this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : 0.72; this.master.connect(this.context.destination);
      }
      if (this.context.state === 'suspended') await this.context.resume();
      return this.context.state === 'running';
    } catch { return false; }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(muted ? 0 : 0.72, this.context.currentTime, 0.012);
  }
  toggleMute(): boolean { this.setMuted(!this.muted); return this.muted; }

  /** Drive loop hum; speed is clamped 0..1 and zero smoothly idles the motor. */
  setEngine(speed: number): void {
    const ctx = this.context; if (!ctx || ctx.state !== 'running' || this.muted || speed <= 0.01) { this.stopEngine(); return; }
    if (!this.engineOsc) {
      this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
      this.engineGain.connect(this.master!);
      this.engineOsc = ctx.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 54;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 210;
      this.engineOsc.connect(filter); filter.connect(this.engineGain); this.engineOsc.start();
    }
    const amount = Math.max(0, Math.min(1, speed));
    this.engineOsc.frequency.setTargetAtTime(43 + amount * 48, ctx.currentTime, 0.08);
    this.engineGain!.gain.setTargetAtTime(0.035 + amount * 0.065, ctx.currentTime, 0.1);
  }
  stopEngine(): void {
    if (!this.context || !this.engineOsc) return;
    this.engineGain?.gain.setTargetAtTime(0, this.context.currentTime, 0.06);
    const osc = this.engineOsc, gain = this.engineGain; this.engineOsc = null; this.engineGain = null;
    setTimeout(() => { try { osc.stop(); osc.disconnect(); gain?.disconnect(); } catch { /* already stopped */ } }, 220);
  }

  play(cue: SoundCue): void {
    const c = this.context; if (!c || c.state !== 'running' || this.muted || cue === 'engine' || cue === 'parade') return;
    const now = c.currentTime;
    const tone = (freq: number, duration: number, type: OscillatorType = 'triangle', volume = 0.12, endFreq?: number, delay = 0) => {
      const osc = c.createOscillator(), gain = c.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, now + delay);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), now + delay + duration);
      gain.gain.setValueAtTime(0.0001, now + delay); gain.gain.exponentialRampToValueAtTime(volume, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
      osc.connect(gain); gain.connect(this.master!); osc.start(now + delay); osc.stop(now + delay + duration + 0.03);
    };
    const noise = (duration: number, volume: number, filterHz: number, delay = 0) => {
      const length = Math.max(1, Math.floor(c.sampleRate * duration));
      const buffer = c.createBuffer(1, length, c.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
      src.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = filterHz;
      gain.gain.value = volume; src.connect(filter); filter.connect(gain); gain.connect(this.master!); src.start(now + delay);
    };
    switch (cue) {
      case 'ratchet': for (let i = 0; i < 4; i++) tone(420 + i * 65, 0.045, 'square', 0.055, 280, i * 0.075); break;
      case 'spark': tone(950, 0.12, 'sawtooth', 0.07, 1800); noise(0.11, 0.055, 4500); break;
      case 'pump': tone(105, 0.32, 'sine', 0.1, 62); tone(180, 0.22, 'triangle', 0.04, 90, 0.12); break;
      case 'fuel': tone(260, 0.13, 'sine', 0.07, 520); tone(520, 0.24, 'sine', 0.06, 780, 0.15); break;
      case 'crunch': noise(0.34, 0.13, 520); tone(92, 0.3, 'sine', 0.1, 38); break;
      case 'dump': tone(120, 0.52, 'sawtooth', 0.07, 48); noise(0.42, 0.08, 700, 0.12); break;
      case 'roller': tone(68, 0.7, 'sawtooth', 0.055, 48); noise(0.55, 0.035, 240); break;
      case 'crane-winch': tone(240, 0.38, 'triangle', 0.075, 500); tone(510, 0.3, 'sine', 0.035, 620, 0.18); break;
      case 'crane-bounce': tone(180, 0.24, 'sine', 0.1, 65); tone(430, 0.12, 'triangle', 0.045, 160, 0.18); break;
      case 'plow': noise(0.42, 0.095, 900); tone(78, 0.4, 'sawtooth', 0.045, 56); break;
      case 'nugget': [660, 880, 1320].forEach((f, i) => tone(f, 0.45, 'sine', 0.08, f * 1.04, i * 0.09)); break;
      case 'rock-thud': tone(82, 0.34, 'sine', 0.16, 32); noise(0.15, 0.05, 380); break;
      case 'fanfare': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.46, 'triangle', 0.09, f, i * 0.15)); break;
      case 'click': tone(720, 0.055, 'sine', 0.045, 580); break;
      case 'engine': case 'parade': break;
    }
  }
  startParade(): void {
    this.stopParade(); if (!this.context || this.context.state !== 'running' || this.muted) return;
    const tune: SoundCue[] = ['nugget', 'fanfare', 'nugget']; let i = 0;
    this.play('fanfare'); this.paradeTimer = setInterval(() => { if (!this.muted) this.play(tune[i++ % tune.length]); }, 1050);
  }
  stopParade(): void { if (this.paradeTimer) clearInterval(this.paradeTimer); this.paradeTimer = null; }
  dispose(): void { this.disposed = true; this.stopParade(); this.stopEngine(); const c = this.context; this.context = null; this.master = null; if (c && c.state !== 'closed') void c.close().catch(() => undefined); }
}
