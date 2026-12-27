import type { WeatherSound } from '../shared/contract.ts';
import type { SoundKit } from './sound-kit.ts';

const SOUND_MPS = 343;
/** Drops a second on the roof in the heaviest rain that can still be told apart. */
const DROPS_PER_S = 26;
/** From the first warning until the snow is on the road, which is when it is at its loudest, and to die away after. */
const SLIDE_ARRIVES_S = 3.7;
const SLIDE_S = SLIDE_ARRIVES_S + 1.8;
const SLIDE_GROWLS = 22;

/** Rain, wind and thunder. */
export class WeatherVoice {
  private readonly kit: SoundKit;
  private readonly outside: AudioNode;
  /** Reaches the driver's ears without going through the bulkhead: the roof is right above. */
  private readonly roof: AudioNode;
  private readonly rainGain: GainNode;
  private readonly rainFilter: BiquadFilterNode;
  private readonly pourGain: GainNode;
  private readonly gustGain: GainNode;
  private readonly gustFilter: BiquadFilterNode;
  private readonly whistleGain: GainNode;
  private readonly whistleFilter: BiquadFilterNode;
  private weather: WeatherSound | null = null;
  private nextDrop = 0;

  constructor(kit: SoundKit, outside: AudioNode, roof: AudioNode) {
    this.kit = kit;
    this.outside = outside;
    this.roof = roof;
    this.rainGain = kit.gain(0, outside);
    this.rainFilter = kit.noiseLoop('highpass', 2600, 0.4, this.rainGain);
    this.pourGain = kit.gain(0, outside);
    kit.noiseLoop('bandpass', 620, 0.5, this.pourGain);
    this.gustGain = kit.gain(0, outside);
    this.gustFilter = kit.noiseLoop('bandpass', 260, 0.9, this.gustGain);
    this.whistleGain = kit.gain(0, outside);
    this.whistleFilter = kit.noiseLoop('bandpass', 900, 14, this.whistleGain);
  }

  set(weather: WeatherSound | null): void {
    this.weather = weather;
    if (!weather) this.silence(this.kit.now);
  }

  /** `speed`: m/s. Driving into rain makes more of it. */
  update(speed: number): void {
    if (!this.weather) return;
    const { rain, wind } = this.weather;
    const { kit } = this;
    const t = kit.now;
    const rush = Math.min(1, speed / 60);
    this.rainGain.gain.setTargetAtTime(rain * (0.1 + rush * 0.06), t, 0.2);
    this.rainFilter.frequency.setTargetAtTime(3400 - rain * 1500, t, 0.3);
    // Only a downpour has a bottom to it.
    this.pourGain.gain.setTargetAtTime(rain * rain * 0.22, t, 0.3);
    // Three slow waves that never line up make gusts nobody can predict.
    const gust = Math.max(0, 0.45 + 0.3 * Math.sin(t * 0.73) + 0.2 * Math.sin(t * 1.31 + 2) + 0.15 * Math.sin(t * 2.9 + 1));
    this.gustGain.gain.setTargetAtTime(wind * gust * 0.75, t, 0.25);
    this.gustFilter.frequency.setTargetAtTime(170 + gust * 330, t, 0.25);
    this.whistleGain.gain.setTargetAtTime(wind * wind * gust * gust * 0.5, t, 0.3);
    this.whistleFilter.frequency.setTargetAtTime(620 + gust * 700, t, 0.4);
    if (rain > 0 && t >= this.nextDrop) {
      const size = Math.random();
      kit.burst(this.roof, 1500 + (1 - size) * 2600, 5, (0.04 + size * size * 0.13) * (0.5 + rain * 0.5), 0.018 + size * 0.02);
      this.nextDrop = t + (0.3 + Math.random() * 1.4) / (DROPS_PER_S * rain);
    }
  }

  /** Lightning struck `distance` metres away: near ones crack, far ones roll. */
  thunder(distance: number): void {
    const { kit, outside } = this;
    const delay = distance / SOUND_MPS;
    const near = Math.max(0, 1 - distance / 900);
    if (near > 0.3) {
      kit.burst(outside, 2400, 0.5, near * 0.9, 0.16, delay);
      kit.burst(outside, 900, 0.5, near, 0.5, delay + 0.03);
    }
    let after = delay + 0.05;
    for (let i = 0; i < 7; i++) {
      const fading = 1 - i / 8;
      kit.burst(outside, 60 + Math.random() * 70 + near * 60, 0.6, (0.5 + near * 0.5) * fading * (0.6 + Math.random() * 0.4), 1.1 + Math.random() * 1.4, after);
      after += 0.12 + Math.random() * 0.5 * (1.4 - near);
    }
  }

  /** A mountainside or a river let go, `distance` metres ahead: a growl that swells until it arrives, then settles. */
  slide(distance: number, kind: 'snow' | 'water' = 'snow'): void {
    const { kit, outside } = this;
    const delay = distance / SOUND_MPS;
    const near = Math.max(0.35, 1 - distance / 260);
    kit.burst(outside, kind === 'snow' ? 420 : 900, 0.7, near * 0.7, 0.35, delay);
    for (let i = 0; i < SLIDE_GROWLS; i++) {
      const since = (i / (SLIDE_GROWLS - 1)) * SLIDE_S;
      const swell = since < SLIDE_ARRIVES_S ? 0.2 + 0.8 * (since / SLIDE_ARRIVES_S) ** 2 : (SLIDE_S - since) / (SLIDE_S - SLIDE_ARRIVES_S);
      const at = delay + since + Math.random() * 0.08;
      kit.burst(outside, 45 + Math.random() * 55, 0.7, near * swell, 0.9, at);
      // What comes with it: hissing powder, or water with stones in it.
      kit.burst(outside, kind === 'snow' ? 1300 + Math.random() * 900 : 500 + Math.random() * 500, 0.5, near * swell * 0.3, 0.6, at);
    }
  }

  silence(t: number): void {
    for (const { gain } of [this.rainGain, this.pourGain, this.gustGain, this.whistleGain]) gain.setTargetAtTime(0, t, 0.3);
  }
}
