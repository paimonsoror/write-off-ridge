import type { SoundKit } from './sound-kit.ts';

/** The van's own little waltz: semitones from A, and beats. `null` is a rest. */
const TUNE: readonly (readonly [semitone: number | null, beats: number])[] = [
  [7, 1], [3, 0.5], [7, 0.5], [12, 1], [10, 1.5], [8, 0.5], [5, 1],
  [8, 1], [5, 0.5], [2, 0.5], [10, 1], [7, 2], [null, 1],
  [3, 0.5], [5, 0.5], [7, 1], [15, 1], [14, 1], [10, 0.5], [12, 0.5], [8, 1],
  [7, 0.5], [5, 0.5], [2, 1], [10, 1], [3, 2.5], [null, 14],
];
const ROOT_HZ = 880;
const BEAT_S = 0.27;
/** A struck comb: the overtones of a bar, not of a string. */
const PARTIALS = [[1, 1, 0.9], [2.76, 0.32, 0.4], [5.4, 0.14, 0.18]] as const;

/** Plays its tune over and over. The more it has been through, the worse it gets. */
export class Chime {
  private readonly kit: SoundKit;
  private readonly out: AudioNode;
  private note = 0;
  private nextAt = 0;

  constructor(kit: SoundKit, out: AudioNode) {
    this.kit = kit;
    this.out = out;
  }

  rewind(): void {
    this.note = 0;
    this.nextAt = 0;
  }

  /** `wear`: 0 fresh from the factory, 1 a wreck. */
  update(wear: number): void {
    const t = this.kit.now;
    if (t < this.nextAt) return;
    const [semitone, beats] = TUNE[this.note]!;
    this.note = (this.note + 1) % TUNE.length;
    // The motor drags, and stumbles.
    this.nextAt = t + beats * BEAT_S * (1 + wear * (0.5 + Math.random() * 0.7));
    if (semitone === null || Math.random() < wear * 0.25) return;
    const sour = (Math.random() - 0.7) * wear * 2.6 - wear * 1.5;
    const hz = ROOT_HZ * 2 ** ((semitone + sour) / 12);
    for (const [ratio, level, seconds] of PARTIALS) {
      const osc = this.kit.ctx.createOscillator();
      osc.frequency.setValueAtTime(hz * ratio, t);
      if (wear > 0.3) osc.frequency.linearRampToValueAtTime(hz * ratio * (1 - wear * 0.07), t + seconds);
      this.kit.ring(this.out, osc, level * 0.16, seconds);
    }
  }
}
