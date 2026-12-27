/**
 * Eight small drawings that act out a setting. `t` is how far along the slider it is, 0..1.
 * 100 by 60, ground at 52, in the game's ink. Redrawn on every change, so they stay plain strings.
 */
import type { TunableKey } from '../shared/contract.ts';

const INK = '#051a16';
const PEN = '#26378f';
const GROUND = 52;

const mix = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));
const n = (value: number): string => value.toFixed(1);

/** Filled shape with an outline that is heavier at the lower left, where the light doesn't reach. */
const solid = (d: string, fill: string, width = 1.9): string =>
  `<path d="${d}" transform="translate(-0.9 1.1)" fill="${INK}" stroke="${INK}" stroke-width="${width}"/><path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}"/>`;
const line = (d: string, width = 1.9, color = INK): string => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
const box = (x: number, y: number, w: number, h: number, r = 1): string =>
  `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}q${r} 0 ${r} ${r}v${n(h - 2 * r)}q0 ${r} ${-r} ${r}h${n(2 * r - w)}q${-r} 0 ${-r} ${-r}v${n(2 * r - h)}q0 ${-r} ${r} ${-r}z`;
const round = (x: number, y: number, r: number): string => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
/** A few ballpoint strokes leaning the way the game's do. */
const shade = (x: number, y: number, count: number, length: number, gap = 2.6): string =>
  line(Array.from({ length: count }, (_, i) => `M${n(x + i * gap)} ${n(y + (i % 2) * 0.8)}l${n(length * 0.55)} ${n(-length * (0.85 + (i % 3) * 0.12))}`).join(''), 0.7, PEN);
const road = (): string => line(`M-2 ${GROUND}H102`, 2.4) + line('M4 56.500h9M26 57h13M58 56.600h10M84 57h8', 1, INK);

const WHEEL = (x: number, y: number, r: number): string =>
  solid(round(x, y, r), '#22302c') + `<path d="${round(x, y, r * 0.55)}" fill="#e9efe9" stroke="${INK}" stroke-width="1.3"/>` + line(`M${n(x - r * 0.5)} ${n(y)}h${n(r)}M${n(x)} ${n(y - r * 0.5)}v${n(r)}`, 1.1);

function weight(t: number): string {
  const s = mix(0.44, 1.12, t);
  const float = Math.max(0, 0.2 - t) * 60;
  const sag = Math.max(0, t - 0.3) * 9;
  const y = GROUND - float + sag;
  const [w, h] = [20 * s, 30 * s];
  const wings = float > 0 ? [-1, 1].map((k) => solid(`M${n(50 + k * w * 0.8)} ${n(y - h * 0.6)}q${k * 9} -12 ${k * 17} -9q${-k * 2} 4 ${-k * 5} 5q${-k * 1} 4 ${-k * 5} 5q${-k * 2} 3 ${-k * 7} 2z`, '#fff', 1.4)).join('') : '';
  const cracks = t > 0.55 ? line(`M34 ${n(GROUND + sag * 0.7)}l-6 4l-3-1l-6 5M66 ${n(GROUND + sag * 0.7)}l5 3l4-2l7 6`, 1.5) : '';
  return (
    line(`M-2 ${GROUND}H${n(50 - w - 8)}Q50 ${n(GROUND + sag * 2)} ${n(50 + w + 8)} ${GROUND}H102`, 2.4) + cracks + wings +
    line(`M${n(50 - 6 * s)} ${n(y - h)}a${n(6.5 * s)} ${n(6.5 * s)} 0 1 1 ${n(12 * s)} 0`, 4.6 * s + 1) +
    solid(`M${n(50 - w * 0.66)} ${n(y - h)}h${n(w * 1.32)}l${n(w * 0.34)} ${n(h)}h${n(-w * 2)}z`, '#5b6f78') +
    shade(50 - w * 0.75, y - 1.5, Math.round(6 * s + 2), 9 * s) +
    `<text x="50" y="${n(y - h * 0.3)}" text-anchor="middle" font-size="${n(13 * s)}" font-weight="900" fill="#fff" stroke="none">KG</text>`
  );
}

function springs(t: number): string {
  const top = mix(35, 15, t);
  const wire = mix(2.4, 5.6, t);
  const turns = 5;
  const step = (GROUND - 3 - top) / turns;
  const lean = (1 - t) * 3;
  let back = '';
  let front = '';
  for (let i = 0; i < turns; i++) {
    const y = top + step * i;
    front += `M${n(36 + lean * Math.sin(i))} ${n(y + step * 0.5)}Q50 ${n(y + step * 0.95)} ${n(64 + lean * Math.cos(i))} ${n(y + step * 0.55)}`;
    back += `M${n(64 + lean * Math.cos(i))} ${n(y + step * 0.55)}Q50 ${n(y + step * 0.7)} ${n(36 + lean * Math.sin(i + 1))} ${n(y + step * 1.5)}`;
  }
  const wobble = t < 0.45 ? line(`M20 ${n(top + 4)}q-5 5 0 10M13 ${n(top + 2)}q-7 8 0 15M80 ${n(top + 4)}q5 5 0 10M87 ${n(top + 2)}q7 8 0 15`, 1.5) : '';
  return (
    road() + wobble + line(back, wire + 2) + line(back, wire * 0.55, '#c9911a') + line(front, wire + 2.6) + line(front, wire, '#ffc629') +
    solid(box(28, top - 11, 44, 12, 2), '#e8432b') + shade(31, top - 0.5, 8, 6) + solid(box(30, GROUND - 4, 40, 4), '#8b999b')
  );
}

function damping(t: number): string {
  const decay = mix(0.55, 9, t ** 1.4);
  let wave = 'M24 12';
  for (let i = 1; i <= 90; i++) {
    const u = i / 90;
    wave += `L${n(24 + u * 74)} ${n(33 - 21 * Math.exp(-decay * u) * Math.cos(u * 34))}`;
  }
  const push = 33 - 21 * Math.exp(-decay * 0.06);
  return (
    line('M24 33H99', 1.1) + line(wave, 6) + line(wave, 3.2, '#e8432b') +
    line(`M12 ${n(push - 8)}V44`, 5) + line(`M12 ${n(push - 8)}V44`, 2.2, '#e9efe9') + solid(box(5, 30, 14, 23, 2), '#2d72c4') + shade(7, 51, 4, 9) + solid(box(3, push - 13, 18, 6, 2), '#8b999b')
  );
}

function rideHeight(t: number, paint: string, art: string, isRide: boolean): string {
  if (isRide) return rideOnStilts(t, art);
  const gap = mix(1.5, 21, t);
  const y = GROUND - gap;
  const cone = Math.min(17, gap - 0.5);
  const wide = 7 + (17 - cone) * 0.45;
  const hub = GROUND - 8.5;
  const body = `M9 ${n(y)}v-9q1-5 9-6l11-2l10-8.500q2-1.5 5-1.500h19q4 0 6 2l9 8.500l12 2q3 1 3 5v9.500z`;
  return (
    line(`M27 ${n(y - 3)}V${n(hub)}M75 ${n(y - 3)}V${n(hub)}`, 4) + solid(body, paint) +
    solid(`M34 ${n(y - 17.5)}l8-6.500h9v6.500zM54 ${n(y - 24)}h9l7 6.500h-16z`, '#bfe3f5', 1.4) + shade(14, y - 1.5, 24, 6, 3.2) +
    WHEEL(27, hub, 8.5) + WHEEL(75, hub, 8.5) +
    solid(`M${n(51 - wide * 0.8)} ${GROUND}L${n(51 - (17 - cone) * 0.2 - 1)} ${n(GROUND - cone)}h${n(2 + (17 - cone) * 0.4)}L${n(51 + wide * 0.8)} ${GROUND}z`, '#ff7a1a', 1.5) +
    (cone > 7 ? line(`M${n(51 - wide * 0.42)} ${n(GROUND - cone * 0.5)}h${n(wide * 0.84)}`, 2.6, '#fff') : '') + road()
  );
}

/** Rides are drawn whole: a jack goes under the picture, and up. */
function rideOnStilts(t: number, art: string): string {
  const gap = mix(2, 17, t);
  const y = GROUND - gap;
  const cross = gap - 2;
  return (
    road() + line(`M38 ${GROUND}L62 ${n(GROUND - cross)}M62 ${GROUND}L38 ${n(GROUND - cross)}`, 3.4) + line(`M38 ${GROUND}L62 ${n(GROUND - cross)}M62 ${GROUND}L38 ${n(GROUND - cross)}`, 1.4, '#ffc629') +
    solid(box(32, y - 1.5, 36, 3.5), '#8b999b') + `<image href="${art}" x="26" y="${n(y - 34.5)}" width="48" height="34" preserveAspectRatio="xMidYMax meet"/>` +
    line(`M14 ${GROUND - 2}V${n(y)}m-3 3l3-4l3 4`, 2)
  );
}

function grip(t: number): string {
  const sticky = Math.max(0, (t - 0.3) / 0.7);
  const slick = Math.max(0, (0.34 - t) / 0.34);
  const x = 50 + slick * 14;
  let gum = '';
  if (sticky > 0) {
    const spread = 14 + sticky * 24;
    gum += solid(`M${n(x - spread)} ${GROUND}q4-${n(3 + sticky * 3)} 10-2q${n(spread - 10)}-${n(5 + sticky * 5)} ${n(spread * 2 - 20)} 0q7-3 10 2z`, '#ff8fb0', 1.5);
    const strands = 1 + Math.round(sticky * 5);
    for (let i = 0; i < strands; i++) {
      const k = (i - (strands - 1) / 2) * (28 / strands);
      gum += line(`M${n(x + k * 0.9)} ${n(GROUND - 9)}Q${n(x + k * 1.2)} ${n(GROUND - 5)} ${n(x + k * 1.5)} ${n(GROUND - 2)}`, 4.4) + line(`M${n(x + k * 0.9)} ${n(GROUND - 9)}Q${n(x + k * 1.2)} ${n(GROUND - 5)} ${n(x + k * 1.5)} ${n(GROUND - 2)}`, 2.4, '#ff8fb0');
    }
  }
  const slide = slick > 0
    ? solid(`M4 ${GROUND}q10-4 30-3t46 0t16 3z`, '#9fdcf5', 1.3) + line(`M8 22h${n(18 + slick * 8)}M3 31h${n(20 + slick * 10)}M10 40h${n(12 + slick * 8)}`, 2.2)
    : '';
  return road() + slide + WHEEL(x, 27, 23.5) + line(`M${n(x - 19)} 17l-3.5-2M${n(x - 11)} 7l-2-4M${n(x + 1)} 3.500v-3M${n(x + 13)} 8l2.5-3.500M${n(x + 20)} 18l3.5-2`, 2.4) + shade(x - 17, 45, 6, 7) + gum;
}

function downforce(t: number, _paint: string, art: string): string {
  const squash = mix(1, 0.66, Math.max(0, t - 0.25));
  const [w, h] = [58, 36 * squash];
  const lift = Math.max(0, 0.12 - t) * 50;
  const roof = GROUND - lift - h * 0.93;
  const palm = mix(-16, roof - 1, Math.min(1, t * 2.4 + 0.18));
  const hand =
    solid(box(38, palm - 40, 22, 28, 1), '#24408f') + solid(box(36, palm - 16, 26, 6, 1.5), '#fff') +
    solid(`M36 ${n(palm - 10)}h27q9 0 11 5q1 5-5 5h-37q-6 0-6-4t10-6z`, '#f3b58d') + line(`M44 ${n(palm)}v-4M52 ${n(palm)}v-4M60 ${n(palm)}v-4`, 1.3) + shade(40, palm - 17, 5, 8, 3.4);
  const push = t > 0.4 ? line(`M12 ${n(roof - 8)}v9l-3-3m3 3l3-3M88 ${n(roof - 8)}v9l-3-3m3 3l3-3`, 2.2) : lift > 0 ? line(`M20 ${GROUND - 2}h10M44 ${GROUND - 3}h12M70 ${GROUND - 2}h10`, 1.6) : '';
  return `${road()}<image href="${art}" x="${n(50 - w * (1 + (1 - squash) * 0.35) / 2)}" y="${n(GROUND - lift - h + 1)}" width="${n(w * (1 + (1 - squash) * 0.35))}" height="${n(h)}" preserveAspectRatio="none"/>${hand}${push}`;
}

function chassis(t: number): string {
  if (t < 0.24) {
    return (
      road() + solid('M24 22h50v30h-50z', '#d8a566') + solid('M74 22l12-7v29l-12 8z', '#b98546') + solid('M24 22l12-7h50l-12 7z', '#e8bd84') +
      line('M46 22v30', 5, '#f2dfb8') + shade(27, 51, 6, 8) +
      `<text x="50" y="42" text-anchor="middle" font-size="9.5" font-weight="900" fill="${INK}" transform="rotate(-6 50 40)">FRAGILE</text>` + line('M80 12l6-6M88 14l7-3', 1.5)
    );
  }
  if (t < 0.62) {
    const count = Math.round(mix(4, 9, (t - 0.24) / 0.38));
    const rivets = Array.from({ length: count }, (_, i) => [20.5, 47.5].map((y) => `<circle cx="${n(24 + (54 * i) / (count - 1))}" cy="${y}" r="1.5"/>`).join('')).join('');
    return road() + solid(box(19, 15, 64, 37, 3), '#a9bcc4') + line('M19 25h64M19 43h64', 1.3) + `<g fill="${INK}">${rivets}</g>` + shade(24, 41, 18, 11, 3) + solid(box(43, 9, 16, 6, 2), '#8b999b');
  }
  const bolts = Math.round(mix(2, 5, (t - 0.62) / 0.38));
  return (
    road() + solid(box(20, 6, 60, 42, 3), '#3f5a56') + solid(box(26, 11, 48, 32, 2), '#567a74') + solid(box(25, 48, 9, 4), '#22302c') + solid(box(66, 48, 9, 4), '#22302c') +
    solid(round(46, 27, 9), '#e9efe9', 1.7) + line('M46 27l4-5M46 19.500v2M46 32.500v2M38.5 27h2M51.5 27h2', 1.5) + line('M62 19v16', 4.6) + line('M62 19v16', 2, '#ffc629') +
    Array.from({ length: bolts }, (_, i) => solid(round(77, 13 + (28 * i) / Math.max(1, bolts - 1), 2), '#ffc629', 1.1)).join('') + shade(29, 42, 7, 9)
  );
}

function bounce(t: number, _paint: string, art: string): string {
  const car = (x: number, y: number, turn: number, size = 25, flat = 1): string =>
    `<image href="${art}" x="${-size / 2}" y="${-size * 0.31 * flat}" width="${size}" height="${size * 0.62 * flat}" preserveAspectRatio="none" transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)})"/>`;
  if (t < 0.14) return road() + line('M8 8Q28 12 42 34', 1.6) + line('M30 40l-9-6M36 33l-5-9M66 40l9-6M60 33l5-9M49 30v-10', 2.4) + car(49, 48, 0, 42, 0.4);
  const keep = mix(0.34, 0.97, t);
  let x = 2;
  let y = GROUND - 8;
  let path = '';
  let ghosts = '';
  let height = 40;
  let turn = -20;
  const reach = mix(40, 29, t);
  path = `M-4 10Q8 12 ${n((x += 12))} ${n(y)}`;
  for (let i = 0; i < 6 && x < 110 && height > 3; i++) {
    height *= keep;
    const next = x + reach * Math.sqrt(height / 30);
    path += `Q${n((x + next) / 2)} ${n(y - height * 1.9)} ${n(next)} ${n(y)}`;
    turn += mix(40, 150, t);
    ghosts += line(`M${n(next - 4)} ${GROUND - 1}l-3-3M${n(next + 4)} ${GROUND - 1}l3-3`, 1.6) + car((x + next) / 2, y - height * 0.95, turn);
    x = next;
  }
  if (x < 90) ghosts += car(Math.min(84, x + 9), y - 1, 0);
  return `${road()}<path d="${path}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="3.5 2.6"/>${ghosts}`;
}

const PICTURES: Readonly<Record<TunableKey, (t: number, paint: string, art: string, isRide: boolean) => string>> = {
  massKg: weight,
  suspensionStiffness: springs,
  suspensionDamping: damping,
  rideHeight,
  tireGrip: grip,
  downforce,
  chassisDurability: chassis,
  crashBounce: bounce,
};

/** `paint` and `art` belong to the player's own vehicle: that is the one being squashed. */
export const drawSetting = (key: TunableKey, t: number, paint: string, art: string, isRide: boolean): string =>
  `<g stroke-linecap="round" stroke-linejoin="round">${PICTURES[key](t, paint, art, isRide)}</g>`;
