import type { ImpactEvent, VehicleState } from '../shared/contract.ts';
import { ROLLER_CATALOG } from '../shared/roller-catalog.ts';
import type { RollerModelId } from '../shared/roller-catalog.ts';
import { RollerWatch } from './roller-watch.ts';
import type { RollerNews } from './roller-watch.ts';
import { LOOP_RATE, LOOP_SPEEDS, renderRolling } from './rolling-loops.ts';
import type { RollingLoop } from './rolling-loops.ts';
import type { SoundKit } from './sound-kit.ts';

type Ring = readonly [hz: number, q: number, level: number];
type Air = readonly [hz: number, q: number, level: number];

interface Body {
  /** What the steady contacts ring in, and what the loose ones do. */
  rings: readonly Ring[];
  loose: readonly Ring[];
  /** The road rubbing along underneath. */
  rub: Air;
  /** Air going round with it when nothing else touches, and how many times a turn it is chopped. */
  whir: Air;
  blades: number;
  /** Sliding instead of rolling. */
  skid: Air;
  /** Share of the squeal of a car's tyres. */
  squeal: number;
  loudness: number;
  /** How much more it gets with speed than it does anyway, from more contacts a second. */
  swell: number;
}

const BODIES: Readonly<Record<RollerModelId, Body>> = {
  hamster_wheel: {
    rings: [[172, 2.5, 1.3], [430, 6, 1.5], [820, 8, 1.5], [1450, 8, 1.1]],
    loose: [[610, 13, 3.2], [1120, 15, 3.6], [1890, 12, 2]],
    rub: [480, 0.7, 0.14], whir: [560, 1.2, 0.8], blades: 12, skid: [1150, 2.2, 0.16], squeal: 0, loudness: 0.36, swell: 0.3,
  },
  hamster_ball: {
    rings: [[118, 2.5, 1.4], [205, 4, 1.8], [342, 5, 1.7], [610, 5, 1.1]],
    loose: [[480, 8, 1.8], [790, 9, 1.8], [1280, 8, 1]],
    rub: [260, 0.8, 0.4], whir: [330, 1.6, 2.2], blades: 2, skid: [560, 1.6, 0.18], squeal: 0, loudness: 0.25, swell: 0,
  },
  giant_tire: {
    rings: [[72, 1, 1.2], [150, 1.2, 1.5], [270, 1.8, 1.9], [440, 2, 0.9]],
    loose: [[300, 1.4, 0.7], [540, 1.6, 0.4], [900, 1.6, 0.13]],
    rub: [380, 0.6, 0.2], whir: [220, 1, 2.2], blades: 5, skid: [620, 1.2, 0.14], squeal: 0.4, loudness: 0.27, swell: 0.15,
  },
};

/** Nothing in here gets past this. Children play it, and they play it a lot. */
const CEILING_HZ = 2400;
/** Turns a second at which the bearing gives up squeaking and starts to run. */
const SQUEAK_FADES = 1.7;
/** Least time between two of the same, s. */
const CLATTER_GAP_S = 0.7;
const HIT_GAP_S = 0.09;

const loops = new Map<RollerModelId, RollingLoop[]>();
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const about = (hz: number, by: number): number => hz * (1 + (Math.random() * 2 - 1) * by);

/**
 * A machine that is nothing but a wheel. There is no engine to hear, only what the road does to it:
 *
 *   contacts -> what rings in it -> road -+
 *   road noise, skid ---------------------+-> ceiling -> out
 *   chopped air, mostly when it flies ----+
 *   feet, squeaks, knocks and blows ------+
 */
export class RollingVoice {
  readonly id: RollerModelId;
  private readonly kit: SoundKit;
  private readonly body: Body;
  private readonly watch: RollerWatch;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly ceiling: BiquadFilterNode;
  private readonly tail: BiquadFilterNode;
  private readonly road: GainNode;
  private readonly layers: { src: AudioBufferSourceNode; gain: GainNode }[];
  private readonly looseGain: GainNode;
  private readonly rubGain: GainNode;
  private readonly rubFilter: BiquadFilterNode;
  private readonly whirGain: GainNode;
  private readonly whirFilter: BiquadFilterNode;
  private readonly chop: OscillatorNode;
  private readonly skidGain: GainNode;
  private lastLook = 0;
  private nextClatter = 0;
  private lastHit = -1;
  private lastBlow = 0;
  private isGone = false;

  constructor(kit: SoundKit, out: AudioNode, id: RollerModelId) {
    this.id = id;
    this.kit = kit;
    this.watch = new RollerWatch(id);
    const body = (this.body = BODIES[id]);
    const { ctx } = kit;

    this.tail = kit.filter('lowpass', CEILING_HZ, 0.6);
    this.tail.connect(out);
    this.ceiling = kit.filter('lowpass', CEILING_HZ, 0.6);
    this.ceiling.connect(this.tail);
    this.road = kit.gain(0, this.ceiling);

    this.looseGain = kit.gain(1, this.road);
    const split = ctx.createChannelSplitter(2);
    const ring = (from: number, rings: readonly Ring[], to: AudioNode): void => {
      for (const [hz, q, level] of rings) {
        const filter = kit.filter('bandpass', hz, q);
        split.connect(filter, from);
        filter.connect(kit.gain(level, to));
      }
    };
    ring(0, body.rings, this.road);
    ring(1, body.loose, this.looseGain);
    this.layers = this.contacts().map((loop) => {
      const buffer = ctx.createBuffer(2, loop[0].length, LOOP_RATE);
      loop.forEach((side, i) => buffer.copyToChannel(side, i));
      const gain = kit.gain(0, split);
      const src = kit.loop(buffer, 0, gain);
      this.sources.push(src);
      return { src, gain };
    });

    const air = ([hz, q]: Air, to: AudioNode): BiquadFilterNode => {
      const filter = kit.filter('bandpass', hz, q);
      filter.connect(to);
      this.sources.push(kit.loop(kit.noise, 1, filter));
      return filter;
    };
    this.rubGain = kit.gain(0, this.ceiling);
    this.rubFilter = air(body.rub, this.rubGain);
    this.skidGain = kit.gain(0, this.ceiling);
    air(body.skid, this.skidGain);
    this.whirGain = kit.gain(0, this.ceiling);
    const chopped = kit.gain(0.5, this.whirGain);
    this.whirFilter = air(body.whir, chopped);
    this.chop = kit.begin(ctx.createOscillator());
    this.chop.connect(kit.gain(0.45, chopped.gain));
    this.sources.push(this.chop);
  }

  /** Share of a car's tyre squeal that fits it. */
  get squeal(): number {
    return this.body.squeal;
  }

  private contacts(): RollingLoop[] {
    let made = loops.get(this.id);
    if (!made) loops.set(this.id, (made = LOOP_SPEEDS.map((speed) => renderRolling(this.id, speed))));
    return made;
  }

  /** `wear`: 0 when new, 1 for a write-off. Wrecked or not, it rolls on until it stops. */
  update(state: VehicleState, wear: number, hush: number): void {
    const { kit } = this;
    const t = kit.now;
    const news = this.watch.look(state, t - this.lastLook);
    this.lastLook = t;
    this.isGone = news.isGone;
    this.roll(news, wear, hush, t);
    if (news.isGone) {
      if (news.hasBurst) this.burst();
      return;
    }
    const turns = news.spin / (Math.PI * 2);
    if (news.hasTurned) this.comeRound(turns, news.contact, wear);
    for (const foot of news.steps) this.step(foot, news);
    if (news.wentOver && t >= this.nextClatter) {
      this.nextClatter = t + CLATTER_GAP_S;
      this.clatter();
    }
    if (news.wobble !== null) this.slap(0.35 + 0.65 * news.wobble);
    if (news.hasSettled) this.settle();
  }

  private roll({ spin, contact, air, slip, surface }: RollerNews, wear: number, hush: number, t: number): void {
    const { body } = this;
    const turns = spin / (Math.PI * 2);
    const fast = clamp01((spin * ROLLER_CATALOG[this.id].radius * 3.6) / ROLLER_CATALOG[this.id].topSpeedKmh);
    // It has to be going somewhere to make a noise, and there is no hard edge to when it does.
    const moving = clamp01(spin / 1.2) ** 1.5;
    const isSoft = surface === 'grass';
    const hard = (isSoft ? 0.35 : 1) * (1 - hush * 0.6);

    const place = Math.min(LOOP_SPEEDS.length - 1, Math.max(0, Math.log(Math.max(turns, 1e-3) / LOOP_SPEEDS[0]) / Math.log(LOOP_SPEEDS[1] / LOOP_SPEEDS[0])));
    this.layers.forEach(({ src, gain }, i) => {
      src.playbackRate.setTargetAtTime(turns / LOOP_SPEEDS[i]!, t, 0.03);
      gain.gain.setTargetAtTime(Math.cos((Math.min(1, Math.abs(place - i)) * Math.PI) / 2), t, 0.03);
    });
    const level = body.loudness * moving * contact;
    this.road.gain.setTargetAtTime(level * hard * (1 - body.swell + body.swell * fast), t, contact > 0 ? 0.02 : 0.035);
    this.looseGain.gain.setTargetAtTime(0.8 + wear * 0.7, t, 0.1);
    this.rubGain.gain.setTargetAtTime(level * body.rub[2] * (0.3 + 0.7 * fast) * (isSoft ? 1.3 : 1), t, 0.03);
    this.rubFilter.frequency.setTargetAtTime(body.rub[0] * (isSoft ? 0.6 : 0.75 + 0.5 * fast), t, 0.06);
    this.skidGain.gain.setTargetAtTime(contact * body.skid[2] * clamp01((slip - 0.4) * 1.2) * hard, t, 0.05);
    this.whirGain.gain.setTargetAtTime(body.loudness * moving * air * body.whir[2] * (0.15 + 0.85 * fast), t, 0.05);
    this.whirFilter.frequency.setTargetAtTime(body.whir[0] * (0.7 + 0.8 * fast), t, 0.06);
    this.chop.frequency.setTargetAtTime(turns * body.blades, t, 0.04);
  }

  // -------------------------------------------------------------- once a turn

  private comeRound(turns: number, contact: number, wear: number): void {
    const { kit, ceiling } = this;
    const calm = 1 / (1 + (turns / SQUEAK_FADES) ** 2);
    switch (this.id) {
      case 'hamster_wheel':
        // Every so often it forgets.
        if (turns > 0.08 && Math.random() > 0.12) this.squeak((0.022 + 0.058 * calm) * (0.7 + Math.random() * 0.5), Math.min(0.24, 0.3 / turns));
        break;
      case 'hamster_ball': {
        if (contact === 0) return;
        const level = (0.12 + 0.2 * calm) * (0.8 + Math.random() * 0.4);
        this.tone(about(410, 0.03), 0.78, level, 0.06);
        kit.burst(ceiling, about(760, 0.08), 5, level * 1.6, 0.025);
        // A cracked seam answers twice.
        if (wear > 0.3) kit.burst(ceiling, about(1150, 0.1), 5, level * 1.4 * wear, 0.02, 0.028);
        break;
      }
      case 'giant_tire':
        // A strip of tread that has let go slaps the road.
        if (wear > 0.4 && contact > 0) kit.burst(ceiling, about(300, 0.1), 1.2, wear * 0.4, 0.05);
        break;
    }
  }

  /** Dry metal on dry metal: up, catch, and down again. Never clean enough to be a note. */
  private squeak(level: number, seconds: number): void {
    const { kit } = this;
    const { ctx, now: t } = kit;
    const end = t + seconds;
    const hz = about(690, 0.05);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.linearRampToValueAtTime(hz * 1.42, t + seconds * 0.35);
    osc.frequency.linearRampToValueAtTime(hz * 1.12, end);
    const grain = ctx.createBufferSource();
    grain.buffer = kit.noise;
    grain.connect(kit.filter('lowpass', 160, 0.7)).connect(kit.gain(hz * 1.6, osc.frequency));
    const env = kit.gain(0, this.ceiling);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + Math.min(0.02, seconds * 0.25));
    env.gain.setValueAtTime(level, t + seconds * 0.45);
    env.gain.linearRampToValueAtTime(0, end);
    osc.connect(env);
    osc.start(t);
    osc.stop(end);
    grain.start(t, Math.random());
    grain.stop(end);
  }

  // -------------------------------------------------------------- whoever is inside

  private step(foot: number, { effort, contact }: RollerNews): void {
    const { kit, ceiling } = this;
    const level = (0.55 + 0.45 * effort) * (0.75 + Math.random() * 0.5) * (contact > 0 ? 1 : 0.7);
    if (this.id === 'hamster_wheel') {
      // Leather soles on wire: heel, then the rest of the shoe.
      kit.burst(ceiling, about(foot ? 330 : 285, 0.07), 1.3, level * 0.6, 0.04);
      kit.burst(ceiling, about(foot ? 1250 : 1080, 0.08), 3, level * 0.34, 0.014);
    } else {
      // Small paws, big bowl.
      kit.burst(ceiling, about(foot < 2 ? 700 : 520, 0.12), 2.6, level * (foot < 2 ? 0.52 : 0.75), 0.018);
    }
  }

  /** Colin, or a hamster, has gone over the top and comes down with everything he had on him. */
  private clatter(): void {
    const { kit, ceiling } = this;
    const isWheel = this.id === 'hamster_wheel';
    this.drop(isWheel ? 135 : 170, 0.45, 0.13);
    let at = 0.03;
    for (let i = 0; i < 6; i++) {
      const fade = 1 - i / 7;
      kit.burst(ceiling, about(isWheel ? 1050 : 560, 0.4), isWheel ? 7 : 4, 0.55 * fade, isWheel ? 0.05 : 0.03, at);
      at += 0.035 + Math.random() * 0.075;
    }
  }

  // -------------------------------------------------------------- falling over

  /** The rim comes down on the other side. */
  private slap(level: number): void {
    const { kit, ceiling } = this;
    if (this.id === 'giant_tire') {
      this.drop(about(96, 0.04), level * 0.75, 0.15);
      kit.burst(ceiling, about(270, 0.08), 1.1, level * 0.7, 0.07);
    } else {
      this.tone(about(262, 0.03), 0.96, level * 0.22, 0.16);
      kit.burst(ceiling, about(880, 0.06), 8, level * 0.6, 0.07);
    }
  }

  private settle(): void {
    const { kit, ceiling } = this;
    if (this.id === 'giant_tire') {
      this.drop(80, 0.7, 0.24);
      // All the air under it has to go somewhere.
      kit.burst(ceiling, 420, 0.6, 0.35, 0.3, 0.02);
    } else {
      this.drop(150, 0.4, 0.12);
      for (let i = 0; i < 4; i++) kit.burst(ceiling, about(900, 0.35), 8, 0.4 / (i + 1), 0.05, i * 0.045);
    }
  }

  // -------------------------------------------------------------- blows

  impact({ kind, severity, damagePoints }: ImpactEvent): void {
    const { kit } = this;
    const t = kit.now;
    if (kind === 'scrape') {
      if (t - this.lastHit < 0.045) return;
      this.lastHit = t;
      this.lastBlow = 0;
      kit.burst(this.ceiling, about(this.id === 'giant_tire' ? 480 : 1150, 0.25), 2.5, 0.1 + severity * 0.3, 0.09);
      return;
    }
    const isCrash = kind === 'crash';
    // They land all the time. It has to stay a pleasure.
    const level = Math.min(1, 0.12 + severity * 1.05) * (isCrash ? 0.9 : this.id === 'hamster_ball' ? 0.45 : 0.6);
    // One blow can arrive in pieces. Only a harder one is news.
    if (t - this.lastHit < HIT_GAP_S && level < this.lastBlow * 1.3) return;
    this.lastHit = t;
    this.lastBlow = level;
    // Bits of ball weigh nothing.
    if (this.isGone) return kit.burst(this.ceiling, about(950, 0.3), 5, level * 0.4, 0.03);
    switch (this.id) {
      case 'hamster_wheel':
        return this.jangle(level, isCrash);
      case 'hamster_ball':
        this.bonk(level);
        if (damagePoints > 0.3 || (isCrash && severity > 0.3)) this.crack(level, 2 + Math.min(8, Math.round(damagePoints)));
        return;
      case 'giant_tire':
        this.bounce(level);
        if (isCrash) kit.burst(this.ceiling, 520, 0.8, level * 0.5, 0.1 + severity * 0.15);
    }
  }

  /** Every rung at once, and then again one by one. */
  private jangle(level: number, isCrash: boolean): void {
    const { kit, ceiling } = this;
    this.drop(110, level * 0.7, 0.14 + level * 0.1);
    this.tone(about(236, 0.03), 0.97, level * 0.3, 0.22);
    kit.burst(ceiling, isCrash ? 700 : 460, 0.8, level * 0.7, 0.07 + level * 0.12);
    let at = 0.004;
    const ticks = Math.round(3 + level * 7);
    for (let i = 0; i < ticks; i++) {
      kit.burst(ceiling, about(1150, 0.45), 9, level * 0.8 * (1 - i / (ticks + 2)), 0.05, at);
      at += 0.012 + Math.random() * 0.028;
    }
  }

  /** A big empty bowl, set down hard. */
  private bonk(level: number): void {
    this.drop(150, level * 0.7, 0.2);
    this.tone(about(212, 0.02), 0.94, level * 0.5, 0.2);
    this.tone(about(347, 0.02), 0.95, level * 0.3, 0.13);
    this.kit.burst(this.ceiling, 520, 1.2, level * 0.6, 0.045);
  }

  /** Plastic giving way: a few sharp ticks, too close together to count. */
  private crack(level: number, ticks: number): void {
    let at = 0;
    for (let i = 0; i < ticks; i++) {
      this.kit.burst(this.ceiling, 850 + Math.random() * 1300, 2.6, level * (0.6 + Math.random() * 0.6), 0.01 + Math.random() * 0.014, at);
      at += 0.007 + Math.random() ** 2 * 0.05;
    }
  }

  /** Two tonnes of air in half a tonne of rubber. It goes down, and then it comes back up. */
  private bounce(level: number): void {
    const { kit, ceiling } = this;
    this.drop(118, level, 0.26);
    kit.burst(ceiling, 260, 0.9, level * 0.8, 0.08);
    this.tone(158, 1.2, level * 0.42, 0.3);
    this.tone(316, 1.2, level * 0.16, 0.2);
  }

  /** The ball is no more. Then it rains ball. */
  private burst(): void {
    const { kit, ceiling } = this;
    this.drop(170, 0.6, 0.3);
    kit.burst(ceiling, 620, 0.6, 0.6, 0.22);
    this.crack(0.6, 9);
    let at = 0.12;
    for (let i = 0; i < 18; i++) {
      const fade = 1 - i / 20;
      kit.burst(ceiling, about(1000, 0.55), 5, 0.5 * fade * (0.5 + Math.random() * 0.5), 0.03, at);
      at += 0.025 + Math.random() * 0.045 + i * 0.004;
    }
  }

  /** A low thump that drops as it dies. Starts from nothing, so it has no click of its own. */
  private drop(hz: number, level: number, seconds: number): void {
    this.tone(hz, 0.42, level, seconds, 'sine');
  }

  /** One mode of a body that was struck. `bend`: how far it slides before it is gone. */
  private tone(hz: number, bend: number, level: number, seconds: number, type: OscillatorType = 'triangle'): void {
    const { kit } = this;
    const osc = kit.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, kit.now);
    osc.frequency.exponentialRampToValueAtTime(hz * bend, kit.now + seconds);
    kit.ring(this.ceiling, osc, level, seconds);
  }

  // -------------------------------------------------------------- hush

  silence(t: number): void {
    this.watch.rewind();
    for (const { gain } of [this.road, this.rubGain, this.skidGain, this.whirGain]) gain.setTargetAtTime(0, t, 0.1);
  }

  /** Another vehicle takes over. */
  dispose(): void {
    const t = this.kit.now;
    for (const { gain } of [this.road, this.rubGain, this.skidGain, this.whirGain]) gain.setTargetAtTime(0, t, 0.02);
    for (const source of this.sources) this.kit.end(source, 0.2);
    this.sources[0]!.onended = () => this.tail.disconnect();
  }
}
