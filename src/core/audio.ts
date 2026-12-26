import type { EngineSound, ImpactEvent, VehicleState } from '../shared/contract.ts';

const MASTER_LEVEL = 0.55;
const HARMONICS = 72;

const DEFAULT_ENGINE: EngineSound = {
  cylinders: 4, idleRpm: 850, redlineRpm: 7000, loudness: 0.9, rasp: 0.4, burble: 0.15, crackle: 0.15, whine: 0,
};

/** Synthesised sound: engine, nitrous, wind, tyres and impacts. No audio files. */
export class GameAudio {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  /** Everything outside the car passes through here, so the cockpit can muffle it. */
  private cabin!: BiquadFilterNode;
  private noise!: AudioBuffer;

  private engine: EngineSound = DEFAULT_ENGINE;
  private engineOscs: OscillatorNode[] = [];
  private engineFilter!: BiquadFilterNode;
  private engineDrive!: WaveShaperNode;
  private engineGain!: GainNode;
  private lumpGain!: GainNode;
  private lumpOsc!: OscillatorNode;
  private whineOsc!: OscillatorNode;
  private whineGain!: GainNode;
  private boostGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private tyreGain!: GainNode;

  private sources: AudioScheduledSourceNode[] = [];
  private isMuted: boolean;
  private isInside = false;
  private lastHit = 0;
  private lastThrottle = 0;
  private crackleUntil = 0;
  private nextCrackle = 0;
  private readonly createContext: () => BaseAudioContext;

  constructor(muted: boolean, createContext: () => BaseAudioContext = () => new AudioContext()) {
    this.isMuted = muted;
    this.createContext = createContext;
  }

  get muted(): boolean {
    return this.isMuted;
  }

  set muted(muted: boolean) {
    this.isMuted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, this.ctx.currentTime, 0.03);
  }

  /** Browsers only allow audio after a user gesture, so call this from Launch. */
  start(): void {
    if (this.ctx) {
      if (this.ctx instanceof AudioContext) void this.ctx.resume();
      return;
    }
    const ctx = this.createContext();
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.isMuted ? 0 : MASTER_LEVEL;
    this.master.connect(limiter);
    this.cabin = this.filter('lowpass', this.openHz, 0.4);
    this.cabin.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.buildEngine();
    this.boostGain = this.gain(0);
    this.noiseLoop('bandpass', 2400, 0.7, this.boostGain);
    this.windGain = this.gain(0);
    this.windFilter = this.noiseLoop('lowpass', 500, 0.5, this.windGain);
    this.tyreGain = this.gain(0);
    this.noiseLoop('bandpass', 1500, 7, this.tyreGain);
    this.setInside(this.isInside);
  }

  /** Fully open filter, kept inside what the output device can represent. */
  private get openHz(): number {
    return Math.min(20000, this.ctx!.sampleRate * 0.45);
  }

  /** Swap the engine note: a different car, a different exhaust, or an exhaust that just fell off. */
  setEngine(sound: EngineSound): void {
    this.engine = sound;
    if (this.ctx) this.applyEngine();
  }

  /** Muffle the outside world when the camera is in the driver's seat. */
  setInside(isInside: boolean): void {
    this.isInside = isInside;
    if (this.ctx) this.cabin.frequency.setTargetAtTime(isInside ? 1500 : this.openHz, this.ctx.currentTime, 0.05);
  }

  update(state: VehicleState, isRunning: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const e = this.engine;
    const load = state.throttle;
    const rpm = e.idleRpm + (e.redlineRpm - e.idleRpm) * state.rpm01 * (state.isBoosting ? 1.06 : 1);
    // One four-stroke cycle is two turns, so the waveform repeats at rpm / 120.
    const cycleHz = rpm / 120;
    this.engineOscs.forEach((osc, i) => osc.frequency.setTargetAtTime(cycleHz * (1 + i * 0.004), t, 0.025));
    this.engineFilter.frequency.setTargetAtTime(
      (260 + e.rasp * 1500) * (0.55 + load * 0.8) + state.rpm01 * (900 + e.rasp * 3200), t, 0.04);
    this.engineGain.gain.setTargetAtTime(isRunning ? e.loudness * (0.13 + load * 0.13 + state.rpm01 * 0.05) : 0, t, 0.06);
    this.lumpOsc.frequency.setTargetAtTime(cycleHz * 0.5, t, 0.05);
    this.lumpGain.gain.setTargetAtTime(e.burble * 0.55 * (1 - state.rpm01) ** 2, t, 0.05);
    this.whineOsc.frequency.setTargetAtTime(700 + state.rpm01 * 3600, t, 0.09);
    this.whineGain.gain.setTargetAtTime(isRunning ? e.whine * state.rpm01 ** 2 * (0.012 + load * 0.035) : 0, t, 0.08);
    this.boostGain.gain.setTargetAtTime(state.isBoosting ? 0.3 : 0, t, state.isBoosting ? 0.03 : 0.12);
    this.backfire(state, isRunning, t);

    const speed = Math.min(1, Math.abs(state.speedKmh) / 260);
    this.windGain.gain.setTargetAtTime(speed * speed * (state.isAirborne ? 0.55 : 0.32), t, 0.1);
    this.windFilter.frequency.setTargetAtTime(300 + speed * 1500, t, 0.1);

    let slip = 0;
    for (const w of state.wheels) if (w.isGrounded && w.surface !== 'grass') slip = Math.max(slip, w.slip);
    const squeal = Math.min(1, Math.max(0, slip - 0.55) * 1.6) * Math.min(1, Math.abs(state.speedKmh) / 40);
    this.tyreGain.gain.setTargetAtTime(squeal * 0.3, t, 0.05);
  }

  impact(event: ImpactEvent): void {
    const ctx = this.ctx;
    if (!ctx || event.severity < 0.03) return;
    const now = ctx.currentTime;
    if (now - this.lastHit < 0.045) return;
    this.lastHit = now;
    const level = Math.min(1, 0.15 + event.severity);

    if (event.kind === 'scrape') {
      this.burst(2600 + Math.random() * 900, 4, level * 0.25, 0.09);
      return;
    }
    // Low thud for mass, noise for crumple, a couple of ringing partials for sheet metal.
    this.thud(event.kind === 'landing' ? 85 : 120, level, 0.16 + event.severity * 0.2);
    this.burst(event.kind === 'landing' ? 380 : 900, 0.8, level * 0.8, 0.12 + event.severity * 0.4);
    if (event.kind === 'crash') {
      this.burst(1900 + Math.random() * 1200, 14, level * 0.7, 0.25);
      if (event.severity > 0.35) this.burst(5200, 1.2, level * 0.35, 0.5, 0.05);
    }
  }

  /** Nitrous bottle going off. */
  explode(): void {
    if (!this.ctx) return;
    this.thud(70, 1, 0.9);
    this.burst(160, 0.5, 1, 1.1);
    this.burst(900, 0.5, 0.8, 0.5);
    this.burst(4200, 0.8, 0.4, 0.8, 0.08);
  }

  /** A body kit piece or wing tearing off. */
  snap(): void {
    if (!this.ctx) return;
    this.burst(2300, 2.5, 0.5, 0.08);
    this.burst(700, 3, 0.4, 0.2, 0.03);
  }

  beep(isFinal: boolean): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = isFinal ? 880 : 440;
    this.envelope(osc, 0.3, isFinal ? 0.5 : 0.16);
  }

  silence(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.crackleUntil = 0;
    for (const g of [this.engineGain, this.whineGain, this.boostGain, this.windGain, this.tyreGain]) {
      g.gain.setTargetAtTime(0, t, 0.15);
    }
  }

  // ------------------------------------------------------------ engine

  private buildEngine(): void {
    const ctx = this.ctx!;
    this.engineGain = this.gain(0);
    this.engineFilter = this.filter('lowpass', 800, 1.1);
    this.engineDrive = ctx.createWaveShaper();
    // The lump modulates level, not pitch: a big cam at idle sounds like it might stall.
    const lumpy = ctx.createGain();
    this.engineDrive.connect(this.engineFilter).connect(lumpy).connect(this.engineGain);
    this.lumpGain = ctx.createGain();
    this.lumpGain.gain.value = 0;
    this.lumpOsc = ctx.createOscillator();
    this.lumpOsc.connect(this.lumpGain).connect(lumpy.gain);
    this.begin(this.lumpOsc);

    for (const level of [0.6, 0.4]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(this.engineDrive);
      this.begin(osc);
      this.engineOscs.push(osc);
    }
    this.whineGain = this.gain(0);
    this.whineOsc = ctx.createOscillator();
    this.whineOsc.connect(this.whineGain);
    this.begin(this.whineOsc);
    this.applyEngine();
  }

  private applyEngine(): void {
    const { cylinders, rasp, burble } = this.engine;
    const real = new Float32Array(HARMONICS);
    const imag = new Float32Array(HARMONICS);
    for (let n = 1; n < HARMONICS; n++) {
      // Firing pulses land on multiples of the cylinder count; rasp keeps the upper ones loud.
      if (n % cylinders === 0) imag[n] = (n / cylinders) ** -(1.7 - rasp);
      // Uneven firing leaks energy into the orders between, strongest at half the firing rate.
      else if (n % (cylinders / 2) === 0) imag[n] = burble * 0.75 * (n / cylinders + 0.5) ** -1.4;
      else real[n] = (burble * 0.16 + 0.025) / Math.sqrt(n);
    }
    const wave = this.ctx!.createPeriodicWave(real, imag);
    for (const osc of this.engineOscs) osc.setPeriodicWave(wave);

    const curve = new Float32Array(257);
    const drive = 1 + rasp * 5;
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 128 - 1) * drive;
      curve[i] = Math.tanh(x) / Math.tanh(drive);
    }
    this.engineDrive.curve = curve;
  }

  /** Pops from unburnt fuel after lifting off at high revs. */
  private backfire(state: VehicleState, isRunning: boolean, t: number): void {
    const { crackle, loudness } = this.engine;
    if (this.lastThrottle > 0.5 && state.throttle <= 0.5 && state.rpm01 > 0.45) this.crackleUntil = t + 0.25 + crackle * 0.8;
    this.lastThrottle = state.throttle;
    if (!isRunning || crackle < 0.05 || t > this.crackleUntil || t < this.nextCrackle) return;
    this.nextCrackle = t + 0.03 + Math.random() * 0.14;
    this.burst(260 + Math.random() * 500, 1.4, crackle * loudness * (0.25 + Math.random() * 0.45), 0.05 + Math.random() * 0.05);
  }

  // ------------------------------------------------------------ building blocks

  private begin(source: AudioScheduledSourceNode): void {
    source.start();
    this.sources.push(source);
  }

  private gain(value: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(this.cabin);
    return g;
  }

  private filter(type: BiquadFilterType, hz: number, q: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  private noiseLoop(type: BiquadFilterType, hz: number, q: number, out: GainNode): BiquadFilterNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.filter(type, hz, q);
    src.connect(filter).connect(out);
    this.begin(src);
    return filter;
  }

  private burst(hz: number, q: number, level: number, seconds: number, delay = 0): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const g = ctx.createGain();
    const t = ctx.currentTime + delay;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    src.connect(this.filter('bandpass', hz, q)).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + seconds);
  }

  private thud(hz: number, level: number, seconds: number): void {
    const osc = this.ctx!.createOscillator();
    osc.frequency.setValueAtTime(hz, this.ctx!.currentTime);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.35, this.ctx!.currentTime + seconds);
    this.envelope(osc, level, seconds);
  }

  private envelope(osc: OscillatorNode, level: number, seconds: number): void {
    const t = this.ctx!.currentTime;
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + seconds);
  }

  dispose(): void {
    for (const s of this.sources) s.stop();
    this.sources = [];
    this.engineOscs = [];
    if (this.ctx instanceof AudioContext) void this.ctx.close();
    this.ctx = null;
  }
}
