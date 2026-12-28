import type { EngineSound, ImpactEvent, VehicleState, WeatherSound } from '../shared/contract.ts';
import { Chime } from './chime.ts';
import { EngineVoice } from './engine-voice.ts';
import { RollingVoice } from './rolling-voice.ts';
import { SoundKit } from './sound-kit.ts';
import { WeatherVoice } from './weather-voice.ts';
import { bleat } from './sheep-voice.ts';
import type { SheepName } from './sheep-voice.ts';

const MASTER_LEVEL = 0.55;
/** Loudest peak the final stage can still round off instead of chopping. */
const HEADROOM = 4;
/** What gets through the bulkhead to the driver's seat. */
const CABIN_HZ = 2200;

/** Synthesised sound: engine, nitrous, wind, tyres and impacts. No audio files. */
export class GameAudio {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  /** Everything outside the car passes through here, so the cockpit can muffle it. */
  private cabin!: BiquadFilterNode;
  private kit!: SoundKit;
  private voice!: EngineVoice;
  /** Instead of an engine, for whatever has none. */
  private rolling: RollingVoice | null = null;
  private chime!: Chime;
  private weatherVoice!: WeatherVoice;
  private weather: WeatherSound | null = null;
  private engine: EngineSound;
  private boostGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private tyreGain!: GainNode;
  private crunchGain!: GainNode;

  private isMuted: boolean;
  private isInside = false;
  private lastHit = 0;
  private readonly createContext: () => BaseAudioContext;

  constructor(muted: boolean, engine: EngineSound, createContext: () => BaseAudioContext = () => new AudioContext()) {
    this.isMuted = muted;
    this.engine = engine;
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
    const kit = (this.kit = new SoundKit(ctx));
    // The limiter reacts too late for a backfire, so round off whatever still sticks out.
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = (i / 512 - 1) * HEADROOM;
      return Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((Math.abs(x) - 0.6) / 0.35));
    });
    limiter.connect(kit.gain(1 / HEADROOM, ceiling));
    ceiling.connect(ctx.destination);
    this.master = kit.gain(this.isMuted ? 0 : MASTER_LEVEL, limiter);
    this.cabin = kit.filter('lowpass', kit.openHz, 0.4);
    this.cabin.connect(this.master);

    this.voice = new EngineVoice(kit, this.cabin, this.engine);
    this.chime = new Chime(kit, this.cabin);
    this.boostGain = kit.gain(0, this.cabin);
    kit.noiseLoop('bandpass', 2400, 0.7, this.boostGain);
    this.windGain = kit.gain(0, this.cabin);
    this.windFilter = kit.noiseLoop('lowpass', 500, 0.5, this.windGain);
    this.tyreGain = kit.gain(0, this.cabin);
    kit.noiseLoop('bandpass', 1500, 7, this.tyreGain);
    this.crunchGain = kit.gain(0, this.cabin);
    // Snow packs down in grains, so the hiss of it is chopped up by slower noise.
    const grains = kit.gain(0.25, this.crunchGain);
    kit.noiseLoop('bandpass', 1700, 0.7, grains);
    const chop = kit.gain(5, grains.gain);
    kit.noiseLoop('bandpass', 45, 0.8, chop);
    this.weatherVoice = new WeatherVoice(kit, this.cabin, this.master);
    this.weatherVoice.set(this.weather);
    this.setInside(this.isInside);
    this.pickVoice();
  }

  /** Swap the engine note: a different car, a different exhaust, or an exhaust that just fell off. */
  setEngine(sound: EngineSound): void {
    this.engine = sound;
    if (!this.ctx) return;
    this.pickVoice();
    if (!sound.rolls) this.voice.set(sound);
  }

  /** Something that rolls gets a voice of its own for as long as it is on the road. */
  private pickVoice(): void {
    const { rolls } = this.engine;
    if (this.rolling?.id === rolls) return;
    this.rolling?.dispose();
    this.rolling = rolls ? new RollingVoice(this.kit, this.cabin, rolls) : null;
    if (rolls) this.voice.silence(this.kit.now);
  }

  /** Another course, with its own weather; null for a fine day. */
  setWeather(weather: WeatherSound | null): void {
    this.weather = weather;
    if (this.ctx) this.weatherVoice.set(weather);
  }

  /** Lightning, so many metres away. The sound takes its time. */
  thunder(distance: number): void {
    if (this.ctx) this.weatherVoice.thunder(distance);
  }

  /** Snow or water coming down, so many metres ahead. */
  slide(distance: number, kind?: 'snow' | 'water'): void {
    if (this.ctx) this.weatherVoice.slide(distance, kind);
  }

  /** A sheep has an opinion. `side`: -1 from the left, 1 from the right. */
  baa(who: SheepName, distance: number, side: number): void {
    if (this.ctx) bleat(this.kit, this.cabin, who, distance, side);
  }

  /** Muffle the outside world when the camera is in the driver's seat. */
  setInside(isInside: boolean): void {
    this.isInside = isInside;
    if (this.ctx) this.cabin.frequency.setTargetAtTime(isInside ? CABIN_HZ : this.kit.openHz, this.ctx.currentTime, 0.05);
  }

  /** `wear`: 0 for a sound vehicle, 1 for a write-off, null when nobody should be playing tunes. */
  update(state: VehicleState, isRunning: boolean, wear: number | null = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const hush = this.weather?.hush ?? 0;
    if (!this.rolling) this.voice.update(state, isRunning);
    else if (wear !== null) this.rolling.update(state, wear, hush);
    else this.rolling.silence(t);
    // It outlives the engine. Of course it does.
    if (this.engine.hasChime && wear !== null) this.chime.update(wear);
    this.boostGain.gain.setTargetAtTime(state.isBoosting ? 0.3 : 0, t, state.isBoosting ? 0.03 : 0.12);

    const speed = Math.min(1, Math.abs(state.speedKmh) / 260);
    this.windGain.gain.setTargetAtTime(speed * speed * (state.isAirborne ? 0.55 : 0.32), t, 0.1);
    this.windFilter.frequency.setTargetAtTime(300 + speed * 1500, t, 0.1);

    let slip = 0;
    for (const w of state.wheels) if (w.isGrounded && w.surface !== 'grass') slip = Math.max(slip, w.slip);
    const squeal = Math.min(1, Math.max(0, slip - 0.55) * 1.6) * Math.min(1, Math.abs(state.speedKmh) / 40);
    this.tyreGain.gain.setTargetAtTime(squeal * 0.3 * (1 - hush) * (this.rolling?.squeal ?? 1), t, 0.05);
    const rolling = state.isAirborne ? 0 : Math.min(1, Math.abs(state.speedKmh) / 90) * (0.5 + Math.min(1, slip) * 0.5);
    this.crunchGain.gain.setTargetAtTime(hush * rolling * 0.4, t, 0.05);
    this.weatherVoice.update(Math.abs(state.speedKmh) / 3.6);
  }

  impact(event: ImpactEvent): void {
    const ctx = this.ctx;
    if (!ctx || event.severity < 0.03) return;
    if (this.rolling) return this.rolling.impact(event);
    const now = ctx.currentTime;
    if (now - this.lastHit < 0.045) return;
    this.lastHit = now;
    const level = Math.min(1, 0.15 + event.severity);

    if (event.kind === 'scrape') {
      this.kit.burst(this.master, 2600 + Math.random() * 900, 4, level * 0.25, 0.09);
      return;
    }
    // Low thud for mass, noise for crumple, a couple of ringing partials for sheet metal.
    this.kit.thud(this.master, event.kind === 'landing' ? 85 : 120, level, 0.16 + event.severity * 0.2);
    this.kit.burst(this.master, event.kind === 'landing' ? 380 : 900, 0.8, level * 0.8, 0.12 + event.severity * 0.4);
    if (event.kind === 'crash') {
      this.kit.burst(this.master, 1900 + Math.random() * 1200, 14, level * 0.7, 0.25);
      if (event.severity > 0.35) this.kit.burst(this.master, 5200, 1.2, level * 0.35, 0.5, 0.05);
    }
  }

  /** Nitrous bottle going off. */
  explode(): void {
    if (!this.ctx) return;
    this.kit.thud(this.master, 70, 1, 0.9);
    this.kit.burst(this.master, 160, 0.5, 1, 1.1);
    this.kit.burst(this.master, 900, 0.5, 0.8, 0.5);
    this.kit.burst(this.master, 4200, 0.8, 0.4, 0.8, 0.08);
  }

  /** A body kit piece or wing tearing off. */
  snap(): void {
    if (!this.ctx) return;
    this.kit.burst(this.master, 2300, 2.5, 0.5, 0.08);
    this.kit.burst(this.master, 700, 3, 0.4, 0.2, 0.03);
  }

  beep(isFinal: boolean): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = isFinal ? 880 : 440;
    this.kit.ring(this.master, osc, 0.3, isFinal ? 0.5 : 0.16);
  }

  /** Something collected: a note higher every time. */
  collect(nth: number): void {
    if (!this.ctx) return;
    this.kit.burst(this.master, 3200, 1.4, 0.35, 0.12);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 523 * 2 ** ([0, 4, 7, 12, 16, 19][Math.min(5, Math.max(0, nth - 1))]! / 12);
    this.kit.ring(this.master, osc, 0.3, 0.4);
  }

  /** Air into a bag, all at once. */
  inflate(): void {
    if (!this.ctx) return;
    this.kit.thud(this.master, 110, 0.9, 0.35);
    this.kit.burst(this.master, 520, 0.7, 0.9, 0.28);
    this.kit.burst(this.master, 2600, 0.6, 0.45, 0.7, 0.05);
  }

  silence(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.voice.silence(t);
    this.rolling?.silence(t);
    this.chime.rewind();
    this.weatherVoice.silence(t);
    for (const g of [this.boostGain, this.windGain, this.tyreGain, this.crunchGain]) {
      g.gain.setTargetAtTime(0, t, 0.15);
    }
  }

  dispose(): void {
    if (this.ctx) this.kit.dispose();
    if (this.ctx instanceof AudioContext) void this.ctx.close();
    this.ctx = this.rolling = null;
  }
}
