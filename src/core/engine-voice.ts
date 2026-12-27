import type { EngineSound, VehicleState } from '../shared/contract.ts';
import { SAMPLES_PER_CYCLE, renderFiring } from './firing-loop.ts';
import type { SoundKit } from './sound-kit.ts';

const TONES = 3;
/** Firing strokes a minute at the redline of the engine the exhausts were tuned on. */
const TUNED_ON = 4 * 7600;

/**
 * An engine and the pipes it breathes through:
 *
 *   firing strokes -> grit -> muffler -+-> ringing pipes -> lope -> pan -> level -> out
 *            truck beat, gas hiss ----+
 *
 * The car decides the firing strokes. The exhaust decides everything after them.
 */
export class EngineVoice {
  private readonly kit: SoundKit;
  private sound!: EngineSound;

  /** One rendered loop per engine, so changing the exhaust or going back to a car is instant. */
  private readonly loops = new Map<readonly number[], AudioBuffer>();
  private readonly strokes: GainNode;
  private engine: AudioBufferSourceNode | null = null;
  private engineRate = 0.3;
  private readonly grit: WaveShaperNode;
  private readonly muffler: BiquadFilterNode;
  private readonly tones: BiquadFilterNode[];
  private readonly sub: OscillatorNode;
  private readonly subGain: GainNode;
  private readonly lope: OscillatorNode;
  private readonly lopeGain: GainNode;
  private readonly strokeGain: GainNode;
  private readonly breathGain: GainNode;
  private readonly breathFilter: BiquadFilterNode;
  private readonly level: GainNode;
  /** Pops and bangs leave through here, on the same side as the pipes. */
  private readonly outlet: StereoPannerNode;
  /** Turbo whistle: a narrow band of moving air, never a clean tone. */
  private readonly whine: BiquadFilterNode;
  private readonly whineGain: GainNode;

  private readonly lastTravel = [0, 0, 0, 0];
  private nextRattle = 0;
  private lastThrottle = 0;
  private overrunUntil = 0;
  private nextShot = 0;

  constructor(kit: SoundKit, out: AudioNode, sound: EngineSound) {
    this.kit = kit;
    const { ctx } = kit;
    const osc = (): OscillatorNode => kit.begin(ctx.createOscillator());

    this.outlet = ctx.createStereoPanner();
    this.outlet.connect(out);
    this.level = kit.gain(0, this.outlet);
    // Modulates level, not pitch: a big cam at idle sounds like it might stall.
    const lumpy = kit.gain(1, this.level);
    this.lope = osc();
    this.lopeGain = kit.gain(0, lumpy.gain);
    this.lope.connect(this.lopeGain);

    this.tones = Array.from({ length: TONES }, () => kit.filter('peaking', 440, 1));
    for (let i = 1; i < TONES; i++) this.tones[i - 1]!.connect(this.tones[i]!);
    this.tones.at(-1)!.connect(lumpy);
    const pipes = this.tones[0]!;

    this.muffler = kit.filter('lowpass', 800, 0.8);
    this.muffler.connect(pipes);
    this.grit = ctx.createWaveShaper();
    this.grit.connect(this.muffler);
    this.strokes = kit.gain(1, this.grit);

    this.sub = osc();
    this.sub.type = 'sawtooth';
    this.subGain = kit.gain(0, this.muffler);
    this.sub.connect(this.subGain);

    this.breathGain = kit.gain(0, pipes);
    this.breathFilter = kit.noiseLoop('bandpass', 1000, 0.8, this.breathGain);
    // The hiss rides on the strokes themselves, so it chuffs in time with them.
    this.strokeGain = kit.gain(0, this.breathGain.gain);
    this.strokes.connect(this.strokeGain);

    this.whineGain = kit.gain(0, out);
    this.whine = kit.noiseLoop('bandpass', 1500, 22, this.whineGain);
    this.set(sound);
  }

  set(sound: EngineSound): void {
    this.useEngine(sound);
    this.sound = sound;
    const { voice } = sound;
    const curve = new Float32Array(513);
    const drive = 1 + voice.grit * voice.grit * 11;
    // Clipping one side earlier than the other adds the even harmonics of something tearing.
    const lean = voice.grit * 0.35;
    const rest = Math.tanh(lean * drive);
    for (let i = 0; i < curve.length; i++) curve[i] = (Math.tanh((i / 256 - 1 + lean) * drive) - rest) / (1 + Math.abs(rest));
    this.grit.curve = curve;

    this.tones.forEach((tone, i) => {
      const { hz, q, db } = voice.tones[i] ?? { hz: 440, q: 1, db: 0 };
      tone.frequency.value = Math.min(hz, this.kit.openHz);
      tone.Q.value = q;
      tone.gain.value = db;
    });
    this.breathFilter.frequency.value = voice.breathHz;
    this.outlet.pan.value = voice.pan;
  }

  private useEngine({ firing, rasp, rough }: EngineSound): void {
    if (this.engine && this.sound.firing === firing) return;
    let loop = this.loops.get(firing);
    if (!loop) {
      const strokes = renderFiring(firing, rasp, rough);
      loop = this.kit.ctx.createBuffer(1, strokes.length, this.kit.ctx.sampleRate);
      loop.copyToChannel(strokes, 0);
      this.loops.set(firing, loop);
    }
    if (this.engine) this.kit.end(this.engine);
    this.engine = this.kit.loop(loop, this.engineRate, this.strokes);
  }

  update(state: VehicleState, isRunning: boolean): void {
    const t = this.kit.now;
    const { sound: e } = this;
    const { voice } = e;
    const load = state.throttle;
    const revs = state.rpm01;
    const rpm = e.idleRpm + (e.redlineRpm - e.idleRpm) * revs * (state.isBoosting ? 1.06 : 1);
    // One four-stroke cycle is two turns.
    const cycleHz = rpm / 120;
    this.engineRate = (cycleHz * SAMPLES_PER_CYCLE) / this.kit.ctx.sampleRate;
    this.engine!.playbackRate.setTargetAtTime(this.engineRate, t, e.flywheel);
    this.sub.frequency.setTargetAtTime((cycleHz * e.firing.length) / 2, t, 0.03);
    // An engine brake lets each stroke out through an open valve: flat, hard and loud.
    const braking = voice.overrun === 'brake' && load < 0.1 && revs > 0.2 ? e.crackle * Math.min(1, (revs - 0.2) * 3) : 0;
    this.lope.frequency.setTargetAtTime(cycleHz * (braking > 0 ? 1.5 : 0.5), t, 0.05);

    // A screaming V12 needs a wider pipe than a lazy V8 to be heard at all.
    const width = Math.sqrt((e.firing.length * e.redlineRpm) / TUNED_ON);
    const muffled = voice.openHz * width * (0.75 + e.rasp * 0.5) * (0.3 + load * 0.4 + revs * 0.3) * (1 + braking);
    this.muffler.frequency.setTargetAtTime(Math.min(this.kit.openHz, muffled), t, 0.04);
    this.level.gain.setTargetAtTime(isRunning ? e.loudness * (0.17 + load * 0.22 + revs * 0.1 + braking * 0.2) : 0, t, 0.06);
    this.lopeGain.gain.setTargetAtTime(e.burble * 0.55 * (1 - revs) ** 2 + voice.lope * 0.55 + braking * 0.45, t, 0.05);
    this.subGain.gain.setTargetAtTime(voice.sub * 0.7, t, 0.05);
    const breath = voice.breath * (0.25 + load * 0.75) * (0.4 + revs * 0.6);
    this.breathGain.gain.setTargetAtTime(breath * 0.5, t, 0.04);
    this.strokeGain.gain.setTargetAtTime(breath * 2.2, t, 0.04);
    this.whine.frequency.setTargetAtTime(1500 + revs * 4500, t, 0.12);
    this.whineGain.gain.setTargetAtTime(isRunning ? e.whine * revs ** 2 * (0.1 + load * 0.35) : 0, t, 0.08);
    this.overrun(load, revs, isRunning, t);
    this.rattle(state, t);
  }

  silence(t: number): void {
    this.overrunUntil = 0;
    this.lastThrottle = 0;
    this.level.gain.setTargetAtTime(0, t, 0.15);
    this.whineGain.gain.setTargetAtTime(0, t, 0.15);
  }

  /** Whatever isn't screwed down answers every bump, engine or no engine. */
  private rattle({ wheels }: VehicleState, t: number): void {
    const { rattle, loudness } = this.sound;
    let jolt = 0;
    for (let i = 0; i < 4; i++) {
      const { compression } = wheels[i]!;
      jolt = Math.max(jolt, Math.abs(compression - this.lastTravel[i]!));
      this.lastTravel[i] = compression;
    }
    if (!rattle || t < this.nextRattle || jolt < 0.004) return;
    const level = Math.min(1, jolt * 9) * rattle.amount * Math.min(1.2, 0.5 + loudness * 0.5);
    this.kit.burst(this.outlet, rattle.hz * (0.75 + Math.random() * 0.6), 9, level, 0.05 + Math.random() * 0.05);
    this.nextRattle = t + 0.035 + Math.random() * 0.06;
  }

  /** What comes out after lifting off at high revs. */
  private overrun(load: number, revs: number, isRunning: boolean, t: number): void {
    const { kit, outlet, sound: { crackle, loudness, voice } } = this;
    const hasLifted = this.lastThrottle > 0.5 && load <= 0.5 && revs > 0.45;
    this.lastThrottle = load;
    if (!isRunning || crackle < 0.05 || voice.overrun === 'none' || voice.overrun === 'brake') return;
    const loud = Math.min(1, crackle * (0.4 + loudness * 0.45));
    if (hasLifted) {
      this.nextShot = t;
      this.overrunUntil = t + { pops: 0.7, gunfire: 1.1, bangs: 1.2, hiss: 0 }[voice.overrun] * (0.5 + crackle * 0.5);
      if (voice.overrun === 'hiss') {
        kit.burst(outlet, 5200, 0.6, loud * 0.8, 0.75, 0.1);
        kit.burst(outlet, 2300, 2, loud * 0.4, 0.28, 0.08);
      }
    }
    if (t >= this.overrunUntil || t < this.nextShot) return;
    const r = Math.random();
    switch (voice.overrun) {
      case 'pops':
        kit.burst(outlet, 800 + r * 700, 2.5, loud * (0.4 + r * 0.5), 0.045);
        this.nextShot = t + 0.05 + Math.random() * 0.15;
        break;
      case 'gunfire':
        kit.burst(outlet, 1400 + r * 2200, 0.9, loud * (0.5 + r * 0.5), 0.05);
        if (r > 0.6) kit.thud(outlet, 170, loud * 0.6, 0.07);
        this.nextShot = t + 0.025 + Math.random() * 0.045;
        break;
      case 'bangs':
        kit.thud(outlet, 105, loud, 0.22);
        kit.burst(outlet, 330, 0.8, loud * (0.7 + r * 0.3), 0.17);
        this.nextShot = t + 0.17 + Math.random() * 0.2;
        break;
    }
  }
}
