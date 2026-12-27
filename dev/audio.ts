/**
 * Exhaust bench. Click a car, then an exhaust, to hear the garage rev.
 *   ?measure=<modelId>,...   render every exhaust offline and report how far apart they are
 *   ?rides                   the bikes, quad, scooters and tricycle
 *   ?trucks                  the big ones
 *   ?rollers                 wheel, ball and tire turned by hand, against the coupe
 *   ?weather                 rain, wind and snow with the engine off, against one car with it on
 *   ?cars=<exhaustId>        the same for all cars on one exhaust; leave it empty for factory
 *
 * Distances are in decibels: the average difference per third-octave band once both sounds are
 * equally loud. Under 3 is hard to tell apart, over 6 is obvious.
 * Purity is the share of the sound in its single loudest tone: a theremin is near 100%.
 * Throb is how much the level shakes 15 to 120 times a second, on speakers without deep bass.
 */
import { GameAudio } from '../src/core/audio.ts';
import { RIDE_SOUNDS, modsFor, resolveVehicle } from '../src/mods/index.ts';
import { ROLLER_SOUNDS } from '../src/mods/engine-sounds.ts';
import { TRUCK_SOUNDS } from '../src/mods/truck-sounds.ts';
import type { EngineSound, ImpactEvent, ModLoadout, VehicleModelId, VehicleState, WeatherSound } from '../src/shared/contract.ts';
import { VEHICLE_CATALOG, VEHICLE_ORDER, specOf, stockConfig } from '../src/shared/vehicle-catalog.ts';
import { RIDE_CATALOG, RIDE_ORDER } from '../src/shared/ride-catalog.ts';
import { ROLLER_CATALOG } from '../src/shared/roller-catalog.ts';
import type { RollerModelId } from '../src/shared/roller-catalog.ts';
import { createReplayState } from '../src/core/replay.ts';

const RATE = 32000;
const PIPES: { id: string | undefined; name: string }[] = [{ id: undefined, name: 'Factory' }, ...modsFor('exhaust').map(({ id, name }) => ({ id, name }))];
const soundOf = (modelId: VehicleModelId, exhaust: string | undefined): EngineSound =>
  resolveVehicle({ ...stockConfig(modelId), mods: { exhaust } as ModLoadout }).sound;

/** The garage rev: two stabs of the throttle, then a hold at full noise and a lift. */
function drive(v: VehicleState, t: number, dt: number): void {
  const isPressed = t < 0.32 || (t > 0.75 && t < 1.25) || (t > 2 && t < 3.4);
  v.throttle = isPressed ? 1 : 0;
  v.rpm01 += ((isPressed ? 0.95 : 0.04) - v.rpm01) * (1 - Math.exp(-(isPressed ? 5.5 : 3.2) * dt));
}

/** Seconds of the run below. */
const RUN_S = 11;
/** A roller gets up to speed, takes a jump and rolls out. Returns how hard it lands, once. */
function rollAlong(v: VehicleState, t: number, dt: number): number {
  const m = v.roller!;
  const wasInAir = v.isAirborne;
  v.isAirborne = t > 5 && t < 6;
  if (!v.isAirborne) m.spin = t < 5 ? 24 * (t / 5) ** 1.4 : 24 * Math.max(0, 1 - (t - 6) / 4) ** 1.3;
  m.roll += m.spin * dt;
  v.speedKmh = m.spin * 4;
  return wasInAir && !v.isAirborne ? 0.4 : 0;
}

function blow(kind: ImpactEvent['kind'], severity: number, damagePoints: number): ImpactEvent {
  const zero = { x: 0, y: 0, z: 0 };
  return { kind, severity, damagePoints, zone: 'front', wheelIndex: null, worldPoint: zero, worldNormal: zero, localPoint: zero, surface: 'asphalt' };
}

const BANDS = Array.from({ length: 24 }, (_, i) => 40 * 2 ** (i / 3)).filter((hz) => hz < 9000);

/** Third-octave levels in dB, from a plain DFT over a few windows. */
function spectrum(d: Float32Array, from: number, to: number): number[] {
  const size = 8192;
  const power = new Float64Array(size / 2);
  let windows = 0;
  for (let at = Math.round(from * RATE); at + size <= Math.round(to * RATE); at += size / 2, windows++) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = d[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    for (let k = 0; k < size / 2; k++) power[k]! += re[k]! ** 2 + im[k]! ** 2;
  }
  return BANDS.map((hz) => {
    let sum = 0;
    for (let k = Math.max(1, Math.round((hz / 2 ** (1 / 6) / RATE) * size)); k <= (hz * 2 ** (1 / 6) * size) / RATE; k++) sum += power[k] ?? 0;
    return 10 * Math.log10(sum / windows / size ** 2 + 1e-12);
  });
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2;
      const x = re[q]! * c - im[q]! * s, y = re[q]! * s + im[q]! * c;
      re[q] = re[p]! - x; im[q] = im[p]! - y; re[p]! += x; im[p]! += y;
    }
  }
}

/** What an ear does to those levels, roughly (A-weighting). */
const EAR = BANDS.map((f) => {
  const f2 = f * f;
  return 20 * Math.log10((12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))) + 2;
});
const loudness = (levels: number[]): number => 10 * Math.log10(levels.reduce((sum, l, i) => sum + 10 ** ((l + EAR[i]!) / 10), 0));

/** Share of what you hear that sits in one tone. */
function purity(d: Float32Array, from: number, to: number): { share: number; hz: number } {
  const size = 8192;
  let sum = 0, windows = 0, hz = 0;
  for (let at = Math.round(from * RATE); at + size <= Math.round(to * RATE); at += size / 2, windows++) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = d[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    const heard = Array.from({ length: size / 2 }, (_, k) => {
      const band = Math.min(BANDS.length - 1, Math.max(0, Math.round(3 * Math.log2(Math.max(1, (k * RATE) / size) / 40))));
      return k < 10 ? 0 : (re[k]! ** 2 + im[k]! ** 2) * 10 ** (EAR[band]! / 10);
    });
    const top = heard.indexOf(Math.max(...heard));
    hz += (top * RATE) / size;
    sum += heard.slice(Math.max(0, top - 3), top + 4).reduce((a, b) => a + b, 0) / heard.reduce((a, b) => a + b, 0);
  }
  return { share: sum / windows, hz: hz / windows };
}

function throb(d: Float32Array, from: number, to: number): number {
  const pole = (hz: number): number => 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  const cut = pole(180), fast = pole(120), slow = pole(15);
  let low1 = 0, low2 = 0, env = 0, mean = 0, sum = 0, base = 0;
  for (let i = Math.round((from - 0.2) * RATE); i < to * RATE; i++) {
    low1 += (d[i]! - low1) * cut;
    const high = d[i]! - low1;
    low2 += (high - low2) * cut;
    env += (Math.abs(high - low2) - env) * fast;
    mean += (env - mean) * slow;
    if (i < from * RATE) continue;
    sum += (env - mean) ** 2;
    base += mean ** 2;
  }
  return Math.sqrt(sum / base);
}

interface Take { name: string; idle: number[]; full: number[]; lift: number[]; peak: number; purity: ReturnType<typeof purity>; throb: number; idleThrob: number }

const WEATHER: Record<string, WeatherSound> = {
  drizzle: { rain: 0.35, wind: 0.1, hush: 0.2 },
  downpour: { rain: 1, wind: 0.45, hush: 0.4 },
  gale: { rain: 0, wind: 1, hush: 0 },
  snow: { rain: 0, wind: 0.35, hush: 0.9 },
};

/** With weather, only the weather: engine off, rolling at 100 km/h. */
async function record(name: string, sound: EngineSound, weather?: WeatherSound): Promise<Take> {
  const seconds = 4.6, step = 128 * 4;
  const ctx = new OfflineAudioContext(2, seconds * RATE, RATE);
  const audio = new GameAudio(false, sound, () => ctx);
  audio.start();
  const { vehicle } = createReplayState();
  vehicle.rpm01 = 0.04;
  if (weather) {
    audio.setWeather(weather);
    vehicle.speedKmh = 100;
  }
  audio.update(vehicle, !weather);
  for (let i = step; i < seconds * RATE; i += step) {
    void ctx.suspend(i / RATE).then(() => {
      drive(vehicle, i / RATE - 0.6, step / RATE);
      audio.update(vehicle, !weather);
      void ctx.resume();
    });
  }
  const buffer = await ctx.startRendering();
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const mono = left.map((l, i) => (l + right[i]!) / 2);
  return { name, idle: spectrum(mono, 0.25, 0.6), full: spectrum(mono, 3.1, 3.95), lift: spectrum(mono, 4.0, 4.6), peak: mono.reduce((m, x) => Math.max(m, Math.abs(x)), 0), purity: purity(mono, 3.1, 3.95), throb: throb(mono, 3.1, 3.95), idleThrob: throb(mono, 0.25, 0.6) };
}

/** Average difference per band at equal loudness, over bands either sound can be heard in. */
function apart(a: number[], b: number[]): number {
  const la = loudness(a), lb = loudness(b);
  let sum = 0, n = 0;
  a.forEach((level, i) => {
    const x = level - la, y = b[i]! - lb;
    if (Math.max(x, y) + EAR[i]! < -38) return;
    sum += Math.abs(Math.max(x, -60) - Math.max(y, -60));
    n++;
  });
  return sum / n;
}

interface Batch { title: string; sounds: [name: string, sound: EngineSound, weather?: WeatherSound][] }

async function measure(batches: Batch[]): Promise<string[]> {
  const lines: string[] = [];
  for (const { title, sounds } of batches) {
    const takes: Take[] = [];
    for (const [name, sound, weather] of sounds) takes.push(await record(name, sound, weather));
    lines.push(`== ${title}`);
    for (const t of takes) lines.push(`${t.name.padEnd(16)} loudness idle ${loudness(t.idle).toFixed(0)}  full ${loudness(t.full).toFixed(0)}  lift ${loudness(t.lift).toFixed(0)} dB   peak ${t.peak.toFixed(2)}   purity ${(t.purity.share * 100).toFixed(0).padStart(3)}% at ${t.purity.hz.toFixed(0).padStart(4)} Hz   throb ${t.throb.toFixed(2)}, idle ${t.idleThrob.toFixed(2)}`);
    lines.push(`${'apart at full'.padEnd(17)}${takes.map((t) => t.name.slice(0, 8).padStart(9)).join('')}`);
    for (const a of takes) lines.push(`${a.name.padEnd(17)}${takes.map((b) => (a === b ? '-' : apart(a.full, b.full).toFixed(1)).padStart(9)).join('')}`);
    const pairs = takes.flatMap((a, i) => takes.slice(i + 1).map((b) => ({ pair: `${a.name} / ${b.name}`, full: apart(a.full, b.full), idle: apart(a.idle, b.idle), lift: apart(a.lift, b.lift) })));
    for (const key of ['full', 'idle', 'lift'] as const) {
      const worst = pairs.toSorted((a, b) => a[key] - b[key])[0]!;
      lines.push(`closest at ${key}: ${worst.pair} ${worst[key].toFixed(1)} dB`);
    }
  }
  return lines;
}

const query = new URLSearchParams(location.search);
const wanted = query.get('measure');
const cars = query.get('cars');
const out = document.querySelector('#out')!;
const isRides = query.has('rides');
const isTrucks = query.has('trucks');
const isRollers = query.has('rollers');
const isWeather = query.has('weather');
if (wanted !== null || cars !== null || isRides || isTrucks || isRollers || isWeather) {
  const models = (wanted ? wanted.split(',') : VEHICLE_ORDER) as VehicleModelId[];
  const car = soundOf('86_coupe', undefined);
  const lines = await measure(isWeather
    ? [{ title: 'Weather', sounds: [['coupe', car], ['dry, coasting', car, { rain: 0, wind: 0, hush: 0 }], ...Object.entries(WEATHER).map(([name, weather]): Batch['sounds'][number] => [name, car, weather])] }]
    : isRollers
    ? [{ title: 'No engine', sounds: [['coupe', car], ...Object.entries(ROLLER_SOUNDS)] }]
    : isTrucks
    ? [{ title: 'All trucks', sounds: Object.entries(TRUCK_SOUNDS) }]
    : isRides
    ? [{ title: 'All rides', sounds: RIDE_ORDER.map((id) => [RIDE_CATALOG[id].name, RIDE_SOUNDS[id]]) }]
    : cars !== null
    ? [{ title: `All cars, ${cars || 'factory'}`, sounds: VEHICLE_ORDER.map((id) => [VEHICLE_CATALOG[id].name, soundOf(id, cars || undefined)]) }]
    : models.map((model) => ({ title: specOf(model).name, sounds: PIPES.map(({ id, name }) => [name, soundOf(model, id)]) })));
  out.textContent = lines.join('\n');
  Object.assign(window, { __ready: lines });
} else {
  const audio = new GameAudio(false, soundOf(VEHICLE_ORDER[0]!, undefined));
  const { vehicle, roller } = createReplayState();
  let model: VehicleModelId = VEHICLE_ORDER[0]!;
  let started = -1;
  let last = 0;
  const play = (sound: EngineSound): void => {
    delete vehicle.roller;
    vehicle.isAirborne = false;
    vehicle.speedKmh = 0;
    audio.start();
    audio.setEngine(sound);
    started = performance.now();
  };
  const button = (host: string, label: string, onClick: () => void): void => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', onClick);
    document.querySelector(host)!.append(b);
  };
  for (const id of VEHICLE_ORDER) button('#cars', VEHICLE_CATALOG[id].name, () => { model = id; play(soundOf(id, undefined)); });
  for (const { id, name } of PIPES) button('#pipes', name, () => play(soundOf(model, id)));
  for (const id of RIDE_ORDER) button('#rides', RIDE_CATALOG[id].name, () => play(RIDE_SOUNDS[id]));
  for (const [id, sound] of Object.entries(TRUCK_SOUNDS)) button('#rides', id, () => play(sound));
  for (const id of Object.keys(ROLLER_SOUNDS) as RollerModelId[]) {
    const { name } = ROLLER_CATALOG[id];
    const roll = (): void => {
      play(ROLLER_SOUNDS[id]);
      vehicle.roller = Object.assign(roller, { roll: 0, spin: 0, passenger: id === 'giant_tire' ? 'wedged' : 'running' });
    };
    button('#rollers', name, roll);
    button('#rollers', `${name}, garage`, () => play(ROLLER_SOUNDS[id]));
  }
  button('#rollers', 'crash', () => audio.impact(blow('crash', 0.7, 8)));
  button('#rollers', 'burst the ball', () => { roller.passenger = 'out'; });
  let sky: WeatherSound | null = null;
  for (const [name, weather] of Object.entries(WEATHER)) button('#weather', name, () => { sky = sky === weather ? null : weather; audio.start(); audio.setWeather(sky); });
  for (const distance of [80, 500, 1500]) button('#weather', `thunder ${distance} m`, () => { audio.start(); audio.thunder(distance); });
  for (const kind of ['snow', 'water'] as const) button('#weather', kind === 'snow' ? 'avalanche' : 'flash flood', () => { audio.start(); audio.slide(75, kind); });
  for (const who of ['ewe', 'boss', 'winker', 'lamb', 'shorn'] as const) button('#weather', who, () => { audio.start(); audio.baa(who, 8, 0); });
  const tick = (now: number): void => {
    // A click can come after the time this frame was given.
    const t = Math.max(0, now - started) / 1000;
    if (started >= 0 && t < (vehicle.roller ? RUN_S : 5)) {
      const landing = vehicle.roller ? rollAlong(vehicle, t, (now - last) / 1000) : 0;
      if (landing) audio.impact(blow('landing', landing, 0));
      if (!vehicle.roller) drive(vehicle, t, (now - last) / 1000);
      audio.update(vehicle, true);
    } else if (sky) {
      vehicle.speedKmh = 100;
      audio.update(vehicle, false);
    } else if (started >= 0) { audio.silence(); started = -1; }
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
