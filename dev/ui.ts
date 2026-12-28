/**
 * Every UI screen on mock data.
 *   ?screen=garage&car=baja_hauler&preset=bouncy_baja|stiff_track|tumbleweed|custom&air_mode=manual|off
 *     &mods=slot:id,slot:id|<build name>&page=mods
 *     &stage=<stage id>&best&board
 *   ?screen=hud&total=55&zone=3&speed=180&air=1.4&heat=0.9&gear=3&rpm=0.9&hit=6.2&muted&live
 *     &gas=0.7&boost
 *     &stunt=live|landed|missed|crash&times=1.8&camera=cockpit
 *     &stage=<stage id>&phase=in_run|flight|aftermath&lip=84&cleared=23&jump=87
 *   ?screen=post&outcome=finished|wrecked|stranded|retired&total=3.4&car=muscle_gt&best&stunts=5&again
 *     &stage=<stage id>&cleared=31&jump=101&lip=128&best=<points>
 *     &rank=3|0&names
 *   ?screen=replay&camera=trackside
 *   ?screen=hud&flash=3
 */
import { CAMERA_MODES } from '../src/shared/contract.ts';
import type {
  AirControl,
  CameraMode,
  DamageState,
  HudFrame,
  RunOutcome,
  RunSummary,
  StagePhase,
  StageRecord,
  StuntEvent,
  TrackZone,
  VehicleModelId,
} from '../src/shared/contract.ts';
import { stockConfig } from '../src/shared/vehicle-catalog.ts';
import { createStageLayout, STAGES } from '../src/stages/index.ts';
import { BUILDS } from '../src/ui/builds.ts';
import { createGameUi } from '../src/ui/index.ts';
import { presetConfig } from '../src/ui/tuning.ts';
import type { PresetId } from '../src/ui/tuning.ts';

const query = new URLSearchParams(location.search);
const text = (key: string, fallback: string) => query.get(key) ?? fallback;
const num = (key: string, fallback: number) => Number(query.get(key) ?? fallback);

const LENGTH = 3400;
const ZONES: TrackZone[] = [
  { id: 'run_in', name: 'Run-in', startM: 0, endM: 180 },
  { id: 'bumps', name: 'Bumps', startM: 180, endM: 900 },
  { id: 'launch_ramps', name: 'Launch Ramps', startM: 900, endM: 1700 },
  { id: 'pillar_gauntlet', name: 'Pillar Gauntlet', startM: 1700, endM: 2450 },
  { id: 'meat_grinder', name: 'The Meat Grinder', startM: 2450, endM: 3250 },
  { id: 'run_out', name: 'Run-out', startM: 3250, endM: 3400 },
];

function mockDamage(total: number): DamageState {
  const mixes: Record<string, number[]> = {
    wheels: [0.2, 0.08, 0.05, 0.1, 0, 0.57],
    front: [0.51, 0.06, 0.13, 0.08, 0.05, 0.17],
    roof: [0.12, 0.1, 0.1, 0.13, 0.4, 0.15],
  };
  const [front, rear, left, right, roof, wheels] = mixes[text('mix', 'front')].map((share) => share * total);
  return {
    totaledPercent: total,
    zones: { front, rear, left, right, roof, wheels },
    isWrecked: total >= 100,
    steeringPull: total > 50 ? 0.3 : 0,
    enginePowerFactor: total > 80 ? 0.6 : 1,
  };
}

const stunt = (kind: StuntEvent['kind'], label: string, points: number, distanceMeters: number, isLanded = false): StuntEvent => ({
  kind,
  label,
  points,
  isLanded,
  startS: 40,
  endS: 43,
  distanceMeters,
});
const STUNTS: StuntEvent[] = [
  stunt('crash', 'Human cannonball', 450, 1984),
  stunt('trick', 'Double barrel roll', 1200, 1240, true),
  stunt('trick', 'Double backflip and barrel roll', 350, 1010),
  stunt('trick', 'Barrel roll', 300, 940, true),
  stunt('crash', 'Roly-poly', 100, 610),
];
const HUD_STUNTS: Record<string, StuntEvent> = { landed: STUNTS[1], missed: STUNTS[2], crash: STUNTS[0] };

/** A board that forgets everything as soon as the page is gone. */
function mockBoard(rank: number | null): NonNullable<RunSummary['board']> {
  const entries = ['Mia', 'Dad', 'Captain Dent', 'Leo', 'Nana Nitro', 'Sir Skids', 'Soggy Waffle'].map((name, i) => ({ name, modelId: '86_coupe' as const, points: i < 2 ? 9400 - i * 1100 : 6900 - i * 500, remembered: 'Pinball', totaledPercent: 80, at: 0 }));
  let mine: (typeof entries)[number] | null = null;
  return {
    rank,
    isKept: !query.has('forgets'),
    names: query.has('names') ? ['Mia', 'Leo', 'Dad'] : [],
    get entries() {
      return mine ? entries.toSpliced(rank! - 1, 0, mine) : entries;
    },
    suggest: () => ['Turbo Pickle', 'Crash Potato', 'Baron Bonk', 'Not My Fault'][Math.floor(Math.random() * 4)]!,
    enter(name) {
      if (!name.trim()) return null;
      mine = { ...entries[0]!, name: name.trim(), points: 6330 };
      return rank;
    },
    undo() {
      const name = mine?.name ?? null;
      mine = null;
      return name;
    },
  };
}

const log: unknown[] = [];
const record = (name: string) => (value?: unknown) => {
  log.push(value === undefined ? name : [name, value]);
};
const ui = createGameUi(document.querySelector<HTMLElement>('#ui')!, {
  onConfigChange: record('config'),
  onLaunch: record('launch'),
  onStageChange: record('stage'),
  onHeadline: record('headline'),
  locateOnCar: () => ({ x: 0.5, y: 0.5 }),
  onRestart: record('restart'),
  onAirbag: record('airbag'),
  onFinishRun: record('finish'),
  onPause: (isPaused) => ui.setPaused(isPaused),
  onTweak: record('tweak'),
  onToggleMute: record('mute'),
  onCycleCamera() {
    log.push('camera');
    camera = CAMERA_MODES[(CAMERA_MODES.findIndex(({ mode }) => mode === camera) + 1) % CAMERA_MODES.length].mode;
    ui.setCamera(camera);
  },
  onWatchReplay: record('replay'),
  onExitReplay: record('exit replay'),
});
let camera = text('camera', 'chase') as CameraMode;
ui.setMuted(query.has('muted'));
ui.setCamera(camera);
Object.assign(window, { __ui: ui, __log: log });

const car = text('car', '86_coupe') as VehicleModelId;
const screen = text('screen', 'garage');

if (screen === 'garage') {
  const preset = text('preset', 'stock');
  const airControl = text('air_mode', 'assist') as AirControl;
  const named = BUILDS.find(({ label }) => label === text('mods', ''));
  const mods = named?.mods ?? Object.fromEntries(text('mods', '').split(',').filter(Boolean).map((pair) => pair.split(':')));
  const records: Record<string, StageRecord> = {
    forty_cars: { points: 2480, cleared: 31, jumpMeters: 101, modelId: 'hyper_halo' },
    fourteen_buses: { points: 5870, cleared: 14, jumpMeters: 152, modelId: 'v12_wedge' },
    claims_backlog: { points: 640, cleared: 3, jumpMeters: 66, modelId: 'micro_van' },
  };
  ui.showGarage(
    preset === 'custom'
      ? { ...stockConfig(car), mods, airControl, massKg: 1500, rideHeight: 0.5, tireGrip: 0.9, downforce: 240, chassisDurability: 1.4 }
      : { ...presetConfig(preset as PresetId, car), mods, airControl },
    {
      selected: query.get('stage'),
      records: query.has('best') ? records : {},
      downhill: { lengthMeters: 3200, bestMeters: query.has('best') ? 2310.6 : null, bestTotaled: null },
    },
  );
  if (query.has('board')) document.querySelector<HTMLElement>('.destination')!.click();
  if (text('page', '') === 'mods') document.querySelector<HTMLElement>('.tab:last-child')!.click();
}

if (screen === 'hud') {
  document.querySelector('#car')!.setAttribute('transform', 'translate(0 -20)');
  const zone = ZONES[num('zone', 2)];
  const total = num('total', 5.4);
  const frame: HudFrame = {
    speedKmh: num('speed', 142),
    gear: num('gear', 3),
    distanceMeters: num('distance', zone.startM + 340),
    trackLengthMeters: LENGTH,
    currentZone: zone.name,
    totaledPercent: total,
    isFinished: false,
    isWrecked: total >= 100,
    rpm01: num('rpm', 0.62),
    elapsedSeconds: 74.2,
    isAirborne: query.has('air'),
    airTimeSeconds: num('air', 0),
    brakeHeat01: num('heat', 0.1),
    nitrous01: query.has('gas') ? num('gas', 1) : undefined,
    isBoosting: query.has('boost'),
    damage: mockDamage(total),
    liveStunt: query.get('stunt') === 'live' ? 'Double barrel roll' : null,
    lastStunt: HUD_STUNTS[text('stunt', '')] ?? null,
    stuntPoints: query.has('stunt') ? 3420 : 0,
    disasterTimes: num('times', 1),
  };
  if (query.has('stage')) {
    // ?screen=hud&stage=<id>&phase=in_run|flight|aftermath&lip=84&cleared=23&jump=87
    const layout = createStageLayout(text('stage', 'forty_cars'));
    frame.stage = {
      phase: text('phase', 'in_run') as StagePhase,
      toLipMeters: num('lip', 84),
      cleared: num('cleared', 0),
      jumpMeters: num('jump', 0),
    };
    ui.showHud(layout.zones, layout.lengthMeters, layout);
    ui.updateHud({ ...frame, stage: { ...frame.stage, phase: 'in_run' } });
  } else ui.showHud(ZONES, LENGTH);
  ui.updateHud({ ...frame, totaledPercent: Math.max(0, total - num('hit', 0)), currentZone: ZONES[0].name });
  ui.updateHud(frame);
  if (query.has('flash')) ui.flash(text('flash', '3'), 60000);
  if (query.has('live')) {
    const start = performance.now();
    const cost: number[] = [];
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const before = performance.now();
      ui.updateHud({
        ...frame,
        distanceMeters: (t * 60) % LENGTH,
        currentZone: ZONES.find((z) => (t * 60) % LENGTH < z.endM)!.name,
        speedKmh: 170 + Math.sin(t) * 150,
        rpm01: (t * 0.7) % 1,
        gear: 1 + (Math.floor(t * 0.7) % 5),
        elapsedSeconds: t,
        totaledPercent: Math.min(99, Math.floor(t * 2) * 1.7 + t * 0.2),
        isAirborne: t % 3 > 1.5,
        airTimeSeconds: Math.max(0, (t % 3) - 1.5),
        brakeHeat01: 0.5 + Math.sin(t * 0.8) * 0.5,
        liveStunt: t % 5 > 2 ? `Barrel roll ${Math.ceil((t % 5) * 2 - 4)}` : null,
        lastStunt: STUNTS[Math.floor(t / 5) % 3],
        stuntPoints: Math.floor(t / 5) * 850,
        disasterTimes: 1 + Math.max(0, Math.floor(t % 6) - 2) * 0.2,
        nitrous01: 1 - ((t * 0.2) % 1),
        isBoosting: t % 2 > 1,
      });
      cost.push(performance.now() - before);
      Object.assign(window, { __cost: cost });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

if (screen === 'post') {
  const outcome = text('outcome', 'finished') as RunOutcome;
  const total = outcome === 'wrecked' ? 100 : num('total', 27.36);
  const distance = outcome === 'finished' ? LENGTH : num('distance', 1984.7);
  const damage = mockDamage(total);
  const stunts = STUNTS.slice(0, num('stunts', 5));
  const summary: RunSummary = {
    outcome,
    config: stockConfig(car),
    telemetry: {
      speedKmh: 0,
      gear: 0,
      distanceMeters: distance,
      trackLengthMeters: LENGTH,
      currentZone: 'Pillar Gauntlet',
      totaledPercent: total,
      isFinished: outcome === 'finished',
      isWrecked: damage.isWrecked,
    },
    damage,
    elapsedSeconds: 102.34,
    topSpeedKmh: 213.4,
    longestAirSeconds: 2.14,
    previousBestMeters: query.has('best') ? 1620.4 : null,
    previousBestTotaled: query.has('best') ? 34.2 : null,
    stunts,
    stuntPoints: stunts.reduce((sum, { points }) => sum + points, 0),
    previousBestStuntPoints: query.has('best') ? 2100 : null,
    canReplay: stunts.length > 0,
    score: {
      points: 6330,
      lines: [
        { kind: 'drive', id: 'distance', what: '1,984 m down the road', points: 1240, why: '' },
        { kind: 'trick', id: 'Double barrel roll', what: 'Double barrel roll', points: 1100, why: '' },
        { kind: 'accident', id: 'lawn_dart', what: 'Lawn dart', points: 340, why: 'Nose first from 12 m up. It lives there now.' },
        { kind: 'accident', id: 'pinball', what: 'Pinball', points: 400, why: 'Hit 6 different things in one go. Extra ball!' },
        { kind: 'accident', id: 'write_off', what: 'Write-off', points: 200, why: '100% totaled. There is a form for that.' },
        { kind: 'chain', id: 'chain', what: 'Disaster \u00d72.4', points: 3050, why: '8 different things went wrong in one go.' },
      ],
      ways: { drive: 1240, tricks: 1100, disaster: 3990 },
      remembered: { id: 'pinball', name: 'Pinball' },
    },
    board: mockBoard(num('rank', 3) || null),
  };
  const stage = STAGES.find(({ id }) => id === query.get('stage'));
  if (stage) {
    // ?screen=post&stage=<id>&cleared=31&jump=101&lip=128&outcome=...&total=34&best
    const cleared = num('cleared', Math.round(stage.count * 0.7));
    const isCleanSweep = cleared === stage.count;
    const hasSurvived = outcome === 'finished';
    const lines = [
      { label: `Cleared ${cleared} of ${stage.count} ${stage.unit.many}`, points: Math.round((400 * cleared) / stage.count) * 5 },
      ...(hasSurvived ? [{ label: `Drove away, ${Math.round(total)}% totaled`, points: 1740 }] : []),
      ...(isCleanSweep ? [{ label: 'Clean sweep', points: 1000 }] : [{ label: 'Bounced over 3 more', points: 75 }]),
      { label: `Flew ${num('jump', 101)} m`, points: 765 },
      { label: '2 flips on the way', points: 1200 },
      ...(hasSurvived ? [{ label: 'Landed on the wheels', points: 500 }] : [{ label: 'Scrap value', points: 400 }]),
      { label: 'Property damage', points: 325 },
    ].sort((a, b) => b.points - a.points);
    summary.stage = {
      report: {
        stage,
        cleared,
        jumpMeters: num('jump', 101),
        hasSurvived,
        points: lines.reduce((sum, { points }) => sum + points, 0),
        lines: num('jump', 101) > 0 ? lines : [],
        isCleanSweep,
        lipKmh: num('lip', 128),
        hasLandedOnWheels: hasSurvived,
        turns: 2,
        bounced: 3,
        propsHit: 13,
      },
      previousBest: query.has('best') ? { points: num('best', 0) || 3120, cleared: 28, jumpMeters: 96, modelId: 'muscle_gt' } : null,
    };
  }
  ui.showPostRun(summary);
  if (query.has('again')) {
    ui.showReplay(STUNTS[0].label);
    ui.showPostRun(summary);
  }
}

if (screen === 'replay') ui.showReplay(STUNTS[0].label);

await document.fonts.ready;
requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(window, { __ready: true })));
