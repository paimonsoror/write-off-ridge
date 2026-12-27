/**
 * Eight small models that act out a setting. `t` is how far along the slider it is, 0..1.
 * 100 by 60, ground at 52, in the sun like everything else. Redrawn on every change, so they stay plain strings.
 */
import type { TunableKey } from '../shared/contract.ts';
import type { VehicleGroupId } from '../shared/vehicle-catalog.ts';

const GROUND = 52;
/** For what is not a thing: movement, and measurements. */
const MARK = '#5d7280';
const STEEL = '#aeb9bd';
const YELLOW = '#ffc02a';
const GUM = '#ff8fb0';

const mix = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));
const n = (value: number): string => value.toFixed(1);

/** Bright on top, in shade underneath. */
const solid = (d: string, fill: string): string => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="url(#set-lit)"/>`;
const line = (d: string, width: number, color = MARK): string => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(width)}"/>`;
/** A round bar or wire: its shaded side, itself, and a glint along the top. */
const bar = (d: string, width: number, color: string): string =>
  line(d, width, color) + line(d, width, 'rgb(29 38 80 / 0.45)') + `<g transform="translate(${n(width * -0.07)} ${n(width * -0.1)})">${line(d, width * 0.72, color)}</g><g transform="translate(${n(width * -0.13)} ${n(width * -0.2)})">${line(d, width * 0.2, 'rgb(255 255 255 / 0.7)')}</g>`;
const box = (x: number, y: number, w: number, h: number, r = 1): string =>
  `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}q${r} 0 ${r} ${r}v${n(h - 2 * r)}q0 ${r} ${-r} ${r}h${n(2 * r - w)}q${-r} 0 ${-r} ${-r}v${n(2 * r - h)}q0 ${-r} ${r} ${-r}z`;
const round = (x: number, y: number, r: number): string => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;

/** Runs on past the drawing: the card is wider than it. `top` is the surface, if it is not level. */
const road = (top = 'H160'): string => `<path d="M-60 ${GROUND}${top}V70H-60z" fill="url(#set-road)"/>`;
const shadow = (x: number, reach: number, y = GROUND): string => `<ellipse cx="${n(x)}" cy="${n(y + 0.8)}" rx="${n(reach)}" ry="1.7" fill="#10182e" opacity="0.38"/>`;

const WHEEL = (x: number, y: number, r: number): string =>
  solid(round(x, y, r), '#34363f') + solid(round(x, y, r * 0.58), '#dfe3e3') + line(`M${n(x - r * 0.42)} ${n(y)}h${n(r * 0.84)}M${n(x)} ${n(y - r * 0.42)}v${n(r * 0.84)}`, r * 0.13, '#8d999d') + solid(round(x, y, r * 0.14), '#6d797d');

function weight(t: number): string {
  const s = mix(0.44, 1.12, t);
  const float = Math.max(0, 0.2 - t) * 60;
  const sag = Math.max(0, t - 0.3) * 9;
  const y = GROUND - float + sag;
  const [w, h] = [20 * s, 30 * s];
  const wings = float > 0 ? [-1, 1].map((k) => solid(`M${n(50 + k * w * 0.8)} ${n(y - h * 0.6)}q${k * 9} -12 ${k * 17} -9q${-k * 2} 4 ${-k * 5} 5q${-k * 1} 4 ${-k * 5} 5q${-k * 2} 3 ${-k * 7} 2z`, '#fff')).join('') : '';
  const cracks = t > 0.55 ? line(`M34 ${n(GROUND + sag * 0.7)}l-6 4l-3-1l-6 5M66 ${n(GROUND + sag * 0.7)}l5 3l4-2l7 6`, 1.1, '#2c2b34') : '';
  return (
    road(`H${n(50 - w - 8)}Q50 ${n(GROUND + sag * 2)} ${n(50 + w + 8)} ${GROUND}H160`) + cracks + shadow(50, w + 1, GROUND + sag * 0.9) + wings +
    bar(`M${n(50 - 6 * s)} ${n(y - h)}a${n(6.5 * s)} ${n(6.5 * s)} 0 1 1 ${n(12 * s)} 0`, 4.6 * s + 1, '#5b6f78') +
    solid(`M${n(50 - w * 0.66)} ${n(y - h)}h${n(w * 1.32)}l${n(w * 0.34)} ${n(h)}h${n(-w * 2)}z`, '#5b6f78') +
    `<text x="50" y="${n(y - h * 0.3)}" text-anchor="middle" font-size="${n(13 * s)}" font-weight="900" fill="#fff" stroke="none">KG</text>`
  );
}

function springs(t: number): string {
  const top = mix(35, 15, t);
  const wire = mix(2.8, 6, t);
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
  return road() + shadow(50, 24) + wobble + line(back, wire * 0.8, '#9a6509') + bar(front, wire, YELLOW) + solid(box(28, top - 11, 44, 12, 2), '#e8432b') + solid(box(30, GROUND - 4, 40, 4), STEEL);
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
    road() + shadow(12, 9) + line('M24 33H99', 0.8) + line(wave, 3.4, '#e8432b') +
    bar(`M12 ${n(push - 8)}V44`, 4.6, '#d5dcde') + solid(box(5, 30, 14, 23, 2), '#2d72c4') + solid(box(3, push - 13, 18, 6, 2), STEEL)
  );
}

function rideHeight(t: number, paint: string, art: string, group: VehicleGroupId): string {
  if (group === 'rides') return rideOnStilts(t, art);
  const gap = mix(1.5, 21, t);
  const y = GROUND - gap;
  const cone = Math.min(17, gap - 0.5);
  const wide = 7 + (17 - cone) * 0.45;
  const hub = GROUND - 8.5;
  const body = `M9 ${n(y)}v-9q1-5 9-6l11-2l10-8.500q2-1.5 5-1.500h19q4 0 6 2l9 8.500l12 2q3 1 3 5v9.500z`;
  return (
    road() + shadow(51, 45) + line(`M27 ${n(y - 3)}V${n(hub)}M75 ${n(y - 3)}V${n(hub)}`, 3.4, '#6d797d') + solid(body, paint) +
    solid(`M34 ${n(y - 17.5)}l8-6.5h9v6.5zM54 ${n(y - 24)}h9l7 6.5h-16z`, '#3b5166') +
    WHEEL(27, hub, 8.5) + WHEEL(75, hub, 8.5) +
    solid(`M${n(51 - wide * 0.8)} ${GROUND}L${n(51 - (17 - cone) * 0.2 - 1)} ${n(GROUND - cone)}h${n(2 + (17 - cone) * 0.4)}L${n(51 + wide * 0.8)} ${GROUND}z`, '#ff7a1a') +
    (cone > 7 ? line(`M${n(51 - wide * 0.42)} ${n(GROUND - cone * 0.5)}h${n(wide * 0.84)}`, 2.6, '#fff') : '')
  );
}

/** Rides are drawn whole: a jack goes under the picture, and up. */
function rideOnStilts(t: number, art: string): string {
  const gap = mix(2, 17, t);
  const y = GROUND - gap;
  const cross = gap - 2;
  return (
    road() + shadow(50, 20) + bar(`M38 ${GROUND}L62 ${n(GROUND - cross)}M62 ${GROUND}L38 ${n(GROUND - cross)}`, 2.6, YELLOW) +
    solid(box(32, y - 1.5, 36, 3.5), STEEL) + `<image href="${art}" x="26" y="${n(y - 34.5)}" width="48" height="34" preserveAspectRatio="xMidYMax meet"/>` +
    line(`M14 ${GROUND - 2}V${n(y)}m-3 3l3-4l3 4`, 1.8)
  );
}

function grip(t: number, _paint: string, art: string, group: VehicleGroupId): string {
  const sticky = Math.max(0, (t - 0.3) / 0.7);
  const slick = Math.max(0, (0.34 - t) / 0.34);
  const x = 50 + slick * 14;
  let gum = '';
  if (sticky > 0) {
    const spread = 14 + sticky * 24;
    gum += solid(`M${n(x - spread)} ${GROUND}q4-${n(3 + sticky * 3)} 10-2q${n(spread - 10)}-${n(5 + sticky * 5)} ${n(spread * 2 - 20)} 0q7-3 10 2z`, GUM);
    const strands = 1 + Math.round(sticky * 5);
    for (let i = 0; i < strands; i++) {
      const k = (i - (strands - 1) / 2) * (28 / strands);
      gum += bar(`M${n(x + k * 0.9)} ${n(GROUND - 9)}Q${n(x + k * 1.2)} ${n(GROUND - 5)} ${n(x + k * 1.5)} ${n(GROUND - 2)}`, 3, GUM);
    }
  }
  const slide = slick > 0
    ? solid(`M4 ${GROUND}q10-4 30-3t46 0t16 3z`, '#a9def4') + line(`M8 22h${n(18 + slick * 8)}M3 31h${n(20 + slick * 10)}M10 40h${n(12 + slick * 8)}`, 2.2)
    : '';
  // A roller is all wheel: it is the one that sticks.
  const wheel = group === 'rollers' ? `<image href="${art}" x="${n(x - 40)}" y="3" width="80" height="50"/>` : WHEEL(x, 27.5, 23.5);
  return road() + shadow(x, 19) + slide + wheel + gum;
}

function downforce(t: number, _paint: string, art: string): string {
  const squash = mix(1, 0.66, Math.max(0, t - 0.25));
  const [w, h] = [58, 36 * squash];
  const lift = Math.max(0, 0.12 - t) * 50;
  const roof = GROUND - lift - h * 0.93;
  const palm = mix(-16, roof - 1, Math.min(1, t * 2.4 + 0.18));
  const hand =
    solid(box(38, palm - 40, 22, 28, 1), '#24408f') + solid(box(36, palm - 16, 26, 6, 1.5), '#fff') +
    solid(`M36 ${n(palm - 10)}h27q9 0 11 5q1 5-5 5h-37q-6 0-6-4t10-6z`, '#f3b58d') + line(`M44 ${n(palm)}v-4M52 ${n(palm)}v-4M60 ${n(palm)}v-4`, 0.9, '#b9744e');
  const push = t > 0.4 ? line(`M12 ${n(roof - 8)}v9l-3-3m3 3l3-3M88 ${n(roof - 8)}v9l-3-3m3 3l3-3`, 2.2) : lift > 0 ? line(`M20 ${GROUND - 2}h10M44 ${GROUND - 3}h12M70 ${GROUND - 2}h10`, 1.6) : '';
  return `${road()}${shadow(50, 32)}<image href="${art}" x="${n(50 - w * (1 + (1 - squash) * 0.35) / 2)}" y="${n(GROUND - lift - h + 1)}" width="${n(w * (1 + (1 - squash) * 0.35))}" height="${n(h)}" preserveAspectRatio="none"/>${hand}${push}`;
}

function chassis(t: number): string {
  if (t < 0.24) {
    return (
      road() + shadow(54, 34) + solid('M24 22h50v30h-50z', '#d8a566') + solid('M74 22l12-7v29l-12 8z', '#a87439') + solid('M24 22l12-7h50l-12 7z', '#edc794') +
      line('M46 22v30', 5, 'rgb(255 244 214 / 0.75)') +
      '<text x="50" y="42" text-anchor="middle" font-size="9.5" font-weight="900" fill="#6b3f12" transform="rotate(-6 50 40)">FRAGILE</text>'
    );
  }
  if (t < 0.62) {
    const count = Math.round(mix(4, 9, (t - 0.24) / 0.38));
    const rivets = Array.from({ length: count }, (_, i) => [20.5, 47.5].map((y) => solid(round(24 + (54 * i) / (count - 1), y, 1.7), '#d9e0e2')).join('')).join('');
    return road() + shadow(51, 34) + solid(box(19, 15, 64, 37, 3), '#8fa3ac') + line('M19 25.5h64M19 43h64', 0.9, '#5f717a') + rivets + solid(box(43, 9, 16, 6, 2), STEEL);
  }
  const bolts = Math.round(mix(2, 5, (t - 0.62) / 0.38));
  return (
    road() + shadow(50, 32) + solid(box(25, 47, 9, 5), '#2b3a3a') + solid(box(66, 47, 9, 5), '#2b3a3a') + solid(box(20, 6, 60, 42, 3), '#33504b') + solid(box(26, 11, 48, 32, 2), '#5d857e') +
    solid(round(46, 27, 9), '#eef1ee') + line('M46 27l4-5M46 19.5v2M46 32.5v2M38.5 27h2M51.5 27h2', 1.3, '#3d4c4c') + bar('M62 19v16', 4, YELLOW) +
    Array.from({ length: bolts }, (_, i) => solid(round(77, 13 + (28 * i) / Math.max(1, bolts - 1), 2), YELLOW)).join('')
  );
}

function bounce(t: number, _paint: string, art: string): string {
  const car = (x: number, y: number, turn: number, size = 25, flat = 1): string =>
    `<image href="${art}" x="${-size / 2}" y="${-size * 0.31 * flat}" width="${size}" height="${size * 0.62 * flat}" preserveAspectRatio="none" transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)})"/>`;
  if (t < 0.14) return road() + shadow(49, 20) + line('M8 8Q28 12 42 34', 1.4) + line('M30 40l-9-6M36 33l-5-9M66 40l9-6M60 33l5-9M49 30v-10', 2) + car(49, 48, 0, 42, 0.4);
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
    ghosts += line(`M${n(next - 4)} ${GROUND - 1}l-3-3M${n(next + 4)} ${GROUND - 1}l3-3`, 1.4) + car((x + next) / 2, y - height * 0.95, turn);
    x = next;
  }
  if (x < 90) ghosts += car(Math.min(84, x + 9), y - 1, 0);
  return `${road()}<path d="${path}" fill="none" stroke="${MARK}" stroke-width="1.4" stroke-dasharray="3.5 2.6"/>${ghosts}`;
}

const PICTURES: Readonly<Record<TunableKey, (t: number, paint: string, art: string, group: VehicleGroupId) => string>> = {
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
export const drawSetting = (key: TunableKey, t: number, paint: string, art: string, group: VehicleGroupId): string =>
  '<defs><linearGradient id="set-lit" x1="0.2" x2="0.45" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.42" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#1d2650" stop-opacity="0.02"/><stop offset="1" stop-color="#1d2650" stop-opacity="0.42"/></linearGradient>' +
  `<linearGradient id="set-road" gradientUnits="userSpaceOnUse" x2="0" y1="${GROUND}" y2="64"><stop offset="0" stop-color="#8b8890"/><stop offset="0.12" stop-color="#6c6a73"/><stop offset="1" stop-color="#4b4a55"/></linearGradient></defs>` +
  `<g stroke-linecap="round" stroke-linejoin="round">${PICTURES[key](t, paint, art, group)}</g>`;
