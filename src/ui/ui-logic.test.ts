import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DamageZone, ModLoadout, RunSummary, StuntEvent, TunableKey, VehicleConfig, VehicleModelId } from '../shared/contract.ts';
import { findMod, MODS, sanitizeMods, SLOT_LABELS } from '../mods/index.ts';
import { CONFIG_LIMITS, MOD_SLOTS } from '../shared/contract.ts';
import { isRide, isRoller, limitsOf, LINEUP, stockConfig, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { COURSES } from '../track/courses/index.ts';
import { BUILDS, matchBuild, withPart } from './builds.ts';
import { shownTenths, splitBreakdown } from './breakdown.ts';
import { group, lapTime, metres } from './format.ts';
import { compareBests, gradeRun, partyOf } from './grade.ts';
import { incidentText, StuntFeed, stuntResult } from './stunts.ts';
import { LOCAL_ADVICE, pickTip } from './tip.ts';
import { effectNote, estimateHandling, matchPreset, presetConfig, PRESETS, presetsFor, settingName, TUNABLE_KEYS, TUNABLES, tunablesFor } from './tuning.ts';

function damage(zones: Partial<Record<DamageZone, number>>, isWrecked = false) {
  const full = { front: 0, rear: 0, left: 0, right: 0, roof: 0, wheels: 0, ...zones };
  const totaledPercent = Object.values(full).reduce((a, b) => a + b, 0);
  return { totaledPercent, zones: full, isWrecked, steeringPull: 0, enginePowerFactor: 1 };
}

function summary(over: Partial<RunSummary> = {}): RunSummary {
  const d = over.damage ?? damage({ front: 20 });
  return {
    outcome: 'finished',
    config: stockConfig('86_coupe'),
    telemetry: {
      speedKmh: 0,
      gear: 1,
      distanceMeters: 3200,
      trackLengthMeters: 3200,
      currentZone: 'Bumps',
      totaledPercent: d.totaledPercent,
      isFinished: true,
      isWrecked: false,
    },
    damage: d,
    elapsedSeconds: 100,
    topSpeedKmh: 180,
    longestAirSeconds: 1,
    previousBestMeters: null,
    previousBestTotaled: null,
    stunts: [],
    stuntPoints: 0,
    previousBestStuntPoints: null,
    canReplay: false,
    ...over,
  };
}

const tenths = (value: number) => Math.round(value * 10);
const sumTenths = (rows: { points: number }[]) => rows.reduce((total, row) => total + tenths(row.points), 0);

test('formats distances and times', () => {
  assert.equal(group(1234567), '1,234,567');
  assert.equal(group(999), '999');
  assert.equal(group(-1500), '-1,500');
  assert.equal(metres(3199.99), '3,199 m');
  assert.equal(metres(-4), '0 m');
  assert.equal(lapTime(102.34), '1:42.3');
  assert.equal(lapTime(59.99), '0:59.9');
  assert.equal(lapTime(0.3), '0:00.3');
});

test('breakdown rows always add up to the displayed total', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {
    const reach = random() * 30;
    const d = damage({
      front: random() * reach,
      rear: random() < 0.3 ? 0 : random() * reach,
      left: random() * reach,
      right: random() * reach,
      roof: random() < 0.5 ? 0 : random() * reach,
      wheels: random() * reach,
    });
    if (d.totaledPercent > 100) continue;
    const { total, rows } = splitBreakdown(d);
    assert.equal(sumTenths(rows), tenths(total));
    for (const row of rows) assert.ok(row.points >= 0);
    // No section drifts by a full displayed step from its true value.
    assert.ok(Math.abs(rows[0].points - d.zones.front) <= 0.11);
  }
});

test('breakdown handles thirds, zero and a full write-off', () => {
  const thirds = splitBreakdown(damage({ front: 100 / 3, rear: 100 / 3, roof: 100 / 3 }, true));
  assert.equal(thirds.total, 100);
  assert.equal(sumTenths(thirds.rows), 1000);
  const clean = splitBreakdown(damage({}));
  assert.equal(clean.total, 0);
  assert.equal(sumTenths(clean.rows), 0);
  const sides = splitBreakdown(damage({ left: 3.2, right: 4.1 }));
  assert.equal(sides.rows.find((row) => row.id === 'sides')!.points, 7.3);
});

test('a running car never shows 100.0', () => {
  assert.equal(shownTenths(99.98, false), 999);
  assert.equal(shownTenths(100, true), 1000);
  assert.equal(shownTenths(-1, false), 0);
});

test('grades follow the displayed figure and cover the whole range', () => {
  assert.equal(gradeRun('finished', 4.9, 1).stamp, 'No-claims bonus');
  assert.equal(gradeRun('finished', 5, 1).stamp, 'Minor claim');
  const stamps = new Set([0, 10, 20, 50, 70, 99.9].map((total) => gradeRun('finished', total, 1).stamp));
  assert.equal(stamps.size, 6);
  assert.equal(gradeRun('wrecked', 100, 0.4).stamp, 'Write-off');
  assert.notEqual(gradeRun('wrecked', 100, 0.1).verdict, gradeRun('wrecked', 100, 0.99).verdict);
  assert.ok(gradeRun('wrecked', 100, 1).verdict);
});

test('a thrown rider gets a claim that fits the machine', () => {
  const moped = partyOf('moped');
  const thrown = gradeRun('thrown', 30, 0.4, moped);
  assert.equal(thrown.stamp, 'Personal injury');
  assert.match(thrown.verdict, /moped and Monsieur Cornichon/);
  assert.match(gradeRun('thrown', 3, 0.4, moped).verdict, /Monsieur Cornichon is a separate form/);
  assert.notEqual(gradeRun('thrown', 30, 1, moped).verdict, thrown.verdict, 'sliding over the line alone is worth a remark');
  assert.match(gradeRun('wrecked', 100, 0.9, partyOf('quad')).verdict, /quad/);
  for (const modelId of LINEUP.filter(isRide)) {
    for (const outcome of ['thrown', 'wrecked', 'stranded', 'finished'] as const) {
      for (const zone of ['front', 'roof', 'wheels', 'left'] as const) {
        const d = damage({ [zone]: 40 });
        const text = pickTip(summary({ outcome, damage: d, config: stockConfig(modelId) }), splitBreakdown(d, modelId));
        assert.doesNotMatch(text, /%|\bcar\b|roof|bottle/, `${modelId} ${outcome} ${zone}`);
      }
    }
  }
});

test('a wheel with somebody in it only hears about what it has', () => {
  const missing = /%|\bcar\b|roof|spring|damping|suspension|ride height|downforce|bottle|steer/i;
  for (const modelId of LINEUP.filter(isRoller)) {
    const { rider } = partyOf(modelId);
    assert.match(gradeRun('thrown', 30, 0.4, partyOf(modelId)).verdict, new RegExp(rider!));
    assert.notEqual(gradeRun('finished', 70, 1, partyOf(modelId)).verdict, gradeRun('finished', 70, 1).verdict);
    for (const outcome of ['thrown', 'wrecked', 'stranded', 'finished', 'overboard'] as const) {
      for (const zone of ['front', 'rear', 'roof', 'wheels', 'left'] as const) {
        for (const { id } of presetsFor(modelId)) {
          const d = damage({ [zone]: 40 });
          assert.doesNotMatch(pickTip(summary({ outcome, damage: d, config: presetConfig(id, modelId) }), splitBreakdown(d, modelId)), missing, `${modelId} ${outcome} ${zone}`);
        }
      }
    }
    for (const key of tunablesFor(modelId)) {
      assert.doesNotMatch(settingName(key, modelId), /tire|chassis/i);
      const stock = stockConfig(modelId)[key];
      for (const value of [stock, limitsOf(modelId)[key].min, limitsOf(modelId)[key].max]) {
        const note = effectNote(key, value, stock, modelId);
        assert.doesNotMatch(note, missing);
        assert.ok(note.length <= 62, `${key}: "${note}" is ${note.length} long`);
      }
    }
    const rows = splitBreakdown(damage({ roof: 10 }), modelId).rows.map(({ label }) => label);
    assert.ok(!rows.includes('Roof') && !rows.includes('Underside'));
  }
});

test('the setups of a roller are its own, under the names every vehicle has', () => {
  for (const modelId of LINEUP) assert.deepEqual(presetsFor(modelId).map(({ id }) => id), PRESETS.map(({ id }) => id));
  const labels = presetsFor('giant_tire').map(({ label }) => label);
  assert.equal(labels.filter((label) => PRESETS.some((preset) => preset.label === label)).length, 1, 'only Stock is the same');
  const [stock, heavy, sticky, bouncy] = PRESETS.map(({ id }) => presetConfig(id, 'giant_tire'));
  assert.ok(heavy!.massKg > stock!.massKg * 1.5);
  assert.ok(sticky!.tireGrip > stock!.tireGrip * 1.4);
  assert.ok(bouncy!.crashBounce > stock!.crashBounce && bouncy!.massKg < stock!.massKg);
});

test('compares with earlier runs', () => {
  const first = compareBests(summary(), 20);
  assert.equal(first.distance.text, 'First run');
  assert.equal(first.totaled.text, 'First finish');
  const better = compareBests(summary({ previousBestMeters: 1842.7, previousBestTotaled: 34.24 }), 20);
  assert.deepEqual(better.distance, { text: 'Was 1,842 m', isRecord: true });
  assert.deepEqual(better.totaled, { text: 'Was 34.2%', isRecord: true });
  const dnf = compareBests(summary({ outcome: 'wrecked', previousBestTotaled: 12 }), 100);
  assert.equal(dnf.totaled.isRecord, false);
});

test('tip follows the worst section and skips levers already used up', () => {
  const tip = (d: ReturnType<typeof damage>, config: Partial<VehicleConfig> = {}, over: Partial<RunSummary> = {}) => {
    const s = summary({ damage: d, config: { ...stockConfig('86_coupe'), ...config }, ...over });
    return pickTip(s, splitBreakdown(d));
  };
  assert.match(tip(damage({ wheels: 30, front: 10 })), /Raise the ride height/);
  assert.match(tip(damage({ wheels: 30 }), { rideHeight: 0.6 }), /stiffen the springs/);
  assert.match(tip(damage({ wheels: 30 }), { rideHeight: 0.6, suspensionStiffness: 80 }), /slow down/);
  assert.match(tip(damage({ front: 30 })), /tire grip/);
  assert.match(tip(damage({ roof: 30 }), { rideHeight: 0.6 }), /Lower the ride height/);
  assert.match(tip(damage({ roof: 30 }), { rideHeight: 0.6, crashBounce: 1 }), /crash bounce down/);
  assert.match(tip(damage({ left: 12, right: 12, front: 20 })), /sideways/);
  assert.match(tip(damage({ front: 2 })), /Breadbox/);
  assert.match(tip(damage({ front: 1 }), {}, { outcome: 'stranded' }), /balance or grip/);
});

test('the roof is only blamed on lying upside down when it was', () => {
  const roof = damage({ roof: 30 });
  const tip = (over: Partial<RunSummary>) => pickTip(summary({ damage: roof, ...over }), splitBreakdown(roof));
  assert.match(tip({ upsideDownSeconds: 6 }), /too long on its roof/);
  assert.match(tip({ upsideDownSeconds: 6, config: stockConfig('quad') }), /too long upside down/);
  assert.match(tip({ upsideDownSeconds: 0.4 }), /^The roof took most of it\. (?!Something)/);
  assert.match(tip({ upsideDownSeconds: 0 }), /came down on it/);
});

test('a heavy that cooked its brakes hears about it, and nobody else does', () => {
  const nose = damage({ front: 30 });
  const tip = (modelId: VehicleModelId, peakBrakeHeat01: number, outcome: RunSummary['outcome'] = 'wrecked') =>
    pickTip(summary({ damage: nose, config: stockConfig(modelId), peakBrakeHeat01, outcome }), splitBreakdown(nose));
  assert.match(tip('semi', 1), /brakes went/);
  assert.match(tip('school_bus', 1, 'overboard'), /brakes went/);
  assert.doesNotMatch(tip('semi', 0.9), /brakes went/);
  assert.doesNotMatch(tip('semi', 1, 'finished'), /brakes went/);
  assert.doesNotMatch(tip('86_coupe', 1), /brakes went/);
});

test('where no slider helps, the tip is about that stretch of road', () => {
  const nose = damage({ front: 30 });
  const best = { ...stockConfig('86_coupe'), tireGrip: 2.4, massKg: 800 };
  const tip = (courseId: string, currentZone: string, config = best) =>
    pickTip(summary({ damage: nose, config, courseId, telemetry: { ...summary().telemetry, currentZone } }), splitBreakdown(nose));
  assert.match(tip('cold_shoulder', 'Avalanche Country'), /avalanche/);
  assert.match(tip('cold_shoulder', 'Avalanche Country', stockConfig('86_coupe')), /tire grip/);
  assert.match(tip('coast', 'Bumps'), /brake earlier/);
  for (const [id, stretches] of Object.entries(LOCAL_ADVICE)) {
    const course = COURSES.find((spec) => spec.id === id);
    assert.ok(course, `no course called ${id}`);
    const zones = course.plan(1).zones.map((zone) => zone.name);
    for (const [name, advice] of Object.entries(stretches)) {
      assert.ok(zones.includes(name), `${id} has no ${name}`);
      assert.doesNotMatch(advice, /%/);
    }
  }
});

test('tips stay inside the pen font, which has no percent sign', () => {
  for (const zone of ['front', 'rear', 'left', 'roof', 'wheels'] as const) {
    for (const id of PRESETS.map((preset) => preset.id)) {
      const d = damage({ [zone]: 40 });
      assert.doesNotMatch(pickTip(summary({ damage: d, config: presetConfig(id, 'muscle_gt') }), splitBreakdown(d)), /%/);
    }
  }
});

test('presets match themselves for every vehicle, and any edit makes them custom', () => {
  for (const modelId of LINEUP) {
    for (const { id } of PRESETS) {
      const config = presetConfig(id, modelId);
      assert.equal(matchPreset(config), id);
      if (!isRoller(modelId)) assert.equal(config.massKg, stockConfig(modelId).massKg);
      for (const key of tunablesFor(modelId)) {
        const { min, max, step } = limitsOf(modelId)[key];
        assert.ok(config[key] >= min && config[key] <= max, `${modelId} ${id} ${key} in range`);
        // A range input only lands on whole steps from its lowest value.
        const steps = (config[key] - min) / step;
        assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${modelId} ${id} ${key} is between two steps`);
        const edited = config[key] + step <= max ? config[key] + step : config[key] - step;
        assert.equal(matchPreset({ ...config, [key]: edited }), null, `${id} ${key} edit`);
      }
    }
  }
});

test('air control is a preference: it never affects preset matching', () => {
  for (const airControl of ['assist', 'manual', 'off'] as const) {
    for (const { id } of PRESETS) {
      assert.equal(matchPreset({ ...presetConfig(id, 'v12_wedge'), airControl }), id);
    }
  }
});

test('Tumbleweed is the wildest setup for every vehicle', () => {
  for (const modelId of LINEUP) {
    const carnage = PRESETS.map(({ id }) => ({ id, score: estimateHandling(presetConfig(id, modelId)).carnage }));
    carnage.sort((a, b) => b.score - a.score);
    assert.equal(carnage[0].id, 'tumbleweed');
    assert.ok(carnage[0].score > carnage[1].score + 0.1);
    const { crashBounce, suspensionDamping } = presetConfig('tumbleweed', modelId);
    assert.equal(crashBounce, 1);
    if (!isRoller(modelId)) assert.ok(suspensionDamping < stockConfig(modelId).suspensionDamping);
  }
});

const stunt = (over: Partial<StuntEvent> = {}): StuntEvent => ({
  kind: 'trick',
  label: 'Backflip',
  points: 300,
  isLanded: true,
  startS: 1,
  endS: 2,
  distanceMeters: 900,
  ...over,
});

test('stunts read differently when landed, missed or crashed', () => {
  assert.equal(incidentText(stunt()), 'Backflip');
  assert.equal(incidentText(stunt({ isLanded: false })), 'Backflip, not landed');
  assert.equal(incidentText(stunt({ label: 'Slingshot!', isLanded: false })), 'Slingshot! Not landed');
  assert.equal(incidentText(stunt({ kind: 'crash', label: 'Tumbled 4 times', isLanded: false })), 'Tumbled 4 times');
  assert.equal(stuntResult(stunt({ kind: 'crash', isLanded: false })), 'crash');
});

test('the stunt sign shows a result long enough to read, then gives way', () => {
  const feed = new StuntFeed();
  const landed = stunt();
  assert.equal(feed.update(null, null, 0).mode, 'none');
  const live = feed.update('Backflip', null, 100);
  assert.deepEqual(live, { mode: 'live', label: 'Backflip' });
  assert.equal(feed.update('Backflip', null, 116), live, 'unchanged frames return the same object');

  const result = feed.update(null, landed, 1000);
  assert.deepEqual(result, { mode: 'result', stunt: landed });
  assert.equal(feed.update('Barrel roll', landed, 2000), result, 'a new stunt waits its turn');
  assert.equal(feed.update('Barrel roll', landed, 2400).mode, 'live');
  assert.equal(feed.update(null, landed, 3000), result, 'and the result returns if that came to nothing');
  assert.equal(feed.update(null, landed, 4000).mode, 'none');

  const repeat = feed.update(null, stunt(), 5000);
  assert.notEqual(repeat, result, 'an identical stunt still counts as new');
  assert.equal(repeat.mode, 'result');
  feed.reset();
  assert.equal(feed.update(null, null, 5001).mode, 'none');
});

test('presets survive the float noise a range input adds', () => {
  const config = presetConfig('stiff_track', 'micro_van');
  assert.equal(matchPreset({ ...config, tireGrip: 2.2000000000000006, rideHeight: 0.14000000000000001 }), 'stiff_track');
});

test('effect notes change with direction', () => {
  for (const key of TUNABLE_KEYS as TunableKey[]) {
    const stock = stockConfig('v12_wedge')[key];
    const { step } = CONFIG_LIMITS[key];
    const seen = new Set([effectNote(key, stock, stock), effectNote(key, stock + step, stock), effectNote(key, stock - step, stock)]);
    assert.equal(seen.size, 3);
    for (const note of seen) assert.ok(note.length <= 62, `${key}: "${note}" is ${note.length} long`);
    assert.ok(TUNABLES[key].label);
  }
});

test('handling estimates stay in range and move the way the notes say', () => {
  for (const modelId of LINEUP) {
    const base = stockConfig(modelId);
    const limits = limitsOf(modelId);
    const at = (over: Partial<VehicleConfig>) => estimateHandling({ ...base, ...over });
    for (const key of TUNABLE_KEYS) {
      for (const value of [limits[key].min, limits[key].max]) {
        for (const score of Object.values(at({ [key]: value }))) assert.ok(score >= 0 && score <= 1);
      }
    }
    assert.ok(at({ crashBounce: 1 }).carnage > at({ crashBounce: 0 }).carnage);
    assert.ok(at({ crashBounce: 1 }).toughness > at({ crashBounce: 0 }).toughness);
    assert.ok(at({ massKg: limits.massKg.max }).pace < at({ massKg: limits.massKg.min }).pace);
    if (!isRoller(modelId)) {
      assert.ok(at({ rideHeight: limits.rideHeight.max }).stability < at({ rideHeight: limits.rideHeight.min }).stability);
      assert.ok(at({ downforce: limits.downforce.max }).jump < at({ downforce: 0 }).jump);
    }
    assert.ok(at({ chassisDurability: 2 }).toughness > at({ chassisDurability: 0.5 }).toughness);
    assert.ok(at({ chassisDurability: 2 }).pace < at({ chassisDurability: 0.5 }).pace);
  }
});

test('every part and slot says what it does in one short line', () => {
  for (const { id, gist } of [...MODS, ...MOD_SLOTS.map((slot) => ({ id: slot, gist: SLOT_LABELS[slot].gist }))]) {
    assert.ok(gist.length > 10 && gist.length <= 44, `${id}: "${gist}" is ${gist.length} long`);
  }
});

test('ready-made builds use real parts and match themselves', () => {
  assert.deepEqual(BUILDS[0]!.mods, {});
  assert.equal(matchBuild(undefined), BUILDS[0]);
  for (const build of BUILDS) {
    assert.deepEqual(sanitizeMods(build.mods), build.mods);
    assert.equal(matchBuild({ ...build.mods }), build);
    for (const slot of MOD_SLOTS) {
      const other = MODS.find((mod) => mod.slot === slot && mod.id !== build.mods[slot])!;
      const changed = withPart(build.mods, slot, other.id);
      assert.equal(findMod(slot, changed[slot]), other);
      assert.notEqual(matchBuild(changed), build);
      assert.deepEqual(withPart(changed, slot, build.mods[slot] ?? null), build.mods);
    }
  }
});

test('handling estimates follow the parts', () => {
  for (const modelId of VEHICLE_ORDER) {
    const stock = estimateHandling(stockConfig(modelId));
    const at = (mods: ModLoadout) => {
      const scores = estimateHandling({ ...stockConfig(modelId), mods });
      for (const score of Object.values(scores)) assert.ok(score >= 0 && score <= 1);
      return scores;
    };
    assert.ok(at({ tires: 'slicks' }).grip > stock.grip);
    assert.ok(at({ tires: 'spares' }).grip < stock.grip);
    assert.ok(at({ suspension: 'slammed' }).stability > stock.stability);
    assert.ok(at({ suspension: 'stilts' }).stability < stock.stability);
    assert.ok(at({ aero: 'picnic_table' }).grip > stock.grip);
    assert.ok(at({ aero: 'picnic_table' }).pace < stock.pace);
    assert.ok(at({ aero: 'big_wing' }).jump < stock.jump);
    assert.ok(at({ body: 'trail_armor' }).toughness > stock.toughness);
    assert.ok(at({ nitrous: 'double_shot' }).jump > stock.jump);
    assert.ok(at({ nitrous: 'bad_idea' }).carnage > stock.carnage);
    assert.deepEqual(at({}), stock);
  }
});
