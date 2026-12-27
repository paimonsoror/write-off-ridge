import type { SoundKit } from './sound-kit.ts';

export type SheepName = 'ewe' | 'boss' | 'winker' | 'lamb' | 'shorn';

interface Bleat {
  hz: number;
  seconds: number;
  /** How often a second the voice shakes. It is what makes it a sheep and not a cow. */
  shake: number;
  /** Size of the throat: below 1 for a big animal. */
  throat: number;
}

const BLEATS: Record<SheepName, Bleat> = {
  ewe: { hz: 215, seconds: 0.62, shake: 9, throat: 1 },
  boss: { hz: 118, seconds: 0.95, shake: 6.5, throat: 0.78 },
  // Has said all there is to say.
  winker: { hz: 190, seconds: 0.4, shake: 8, throat: 0.96 },
  lamb: { hz: 430, seconds: 0.5, shake: 12, throat: 1.35 },
  // It is cold without a coat.
  shorn: { hz: 265, seconds: 0.72, shake: 15, throat: 1.08 },
};

/** Where a flat "aah" through the nose rings, with how sharply and how loudly. */
const VOWEL = [[760, 7, 1], [1500, 8, 0.62], [2700, 9, 0.34]] as const;
/** The lips take this long to part: the B of the baa. */
const LIPS_S = 0.07;

/** One dry remark. `side`: -1 from the left, 1 from the right. */
export function bleat(kit: SoundKit, out: AudioNode, who: SheepName, distance: number, side: number): void {
  const { hz, seconds, shake, throat } = BLEATS[who];
  const { ctx, now: t } = kit;
  const end = t + seconds;
  const pan = ctx.createStereoPanner();
  pan.pan.value = side * 0.7;
  pan.connect(out);

  const mouth = kit.gain(0, pan);
  const level = 1.5 / (1 + distance / 22);
  mouth.gain.setValueAtTime(0, t);
  mouth.gain.linearRampToValueAtTime(level * 0.25, t + 0.02);
  mouth.gain.linearRampToValueAtTime(level, t + LIPS_S * 1.6);
  mouth.gain.setValueAtTime(level, end - 0.16);
  mouth.gain.linearRampToValueAtTime(0, end);

  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  // Up a little, then down for the rest of it: not angry, just disappointed.
  voice.frequency.setValueAtTime(hz * 0.93, t);
  voice.frequency.linearRampToValueAtTime(hz * 1.06, t + 0.12);
  voice.frequency.linearRampToValueAtTime(hz * 0.84, end);
  const breath = ctx.createBufferSource();
  breath.buffer = kit.noise;

  const throb = kit.gain(0.62, mouth);
  const shaker = ctx.createOscillator();
  shaker.frequency.value = shake * (0.95 + Math.random() * 0.1);
  shaker.connect(kit.gain(0.38, throb.gain));
  shaker.connect(kit.gain(hz * 0.035, voice.frequency));

  const air = kit.gain(0.12, throb);
  for (const [ring, q, loud] of VOWEL) {
    const formant = kit.filter('bandpass', ring * throat, q);
    // A shut mouth hums low; it opens into the vowel.
    formant.frequency.setValueAtTime(ring * throat * 0.45, t);
    formant.frequency.linearRampToValueAtTime(ring * throat, t + LIPS_S);
    formant.connect(kit.gain(loud, throb));
    voice.connect(formant);
  }
  breath.connect(kit.filter('bandpass', 2300 * throat, 1.2)).connect(air);
  for (const source of [voice, shaker]) {
    source.start(t);
    source.stop(end);
  }
  breath.start(t, Math.random());
  breath.stop(end);
}
