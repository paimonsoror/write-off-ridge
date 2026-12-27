import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { stockConfig } from '../shared/vehicle-catalog.ts';
import { COURSES } from '../track/courses/index.ts';
import { SaveData } from './save-data.ts';

const KEY = 'write-off-ridge:v1';
const disk = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) },
});

const attempt = { points: 4000, cleared: 31, jumpMeters: 107, modelId: '86_coupe' } as const;

it('finds the best downhill results over all cars', () => {
  disk.clear();
  const save = new SaveData();
  assert.deepEqual(save.bestOverall(), { bestMeters: null, bestTotaled: null });
  save.submit('86_coupe', 3200, 14, true, 0);
  save.submit('micro_van', 900, 100, false, 0);
  assert.deepEqual(save.bestOverall(), { bestMeters: 3200, bestTotaled: 14 });
});

it('remembers a ride, inside its own slider ranges', () => {
  disk.clear();
  const save = new SaveData();
  save.config = { ...stockConfig('tricycle'), massKg: 3000 };
  save.submit('tricycle', 410, 22, false, 900);
  const later = new SaveData();
  assert.equal(later.config.modelId, 'tricycle');
  assert.equal(later.config.massKg, 280);
  assert.equal(later.bestOverall().bestMeters, 410);
});

it('keeps every downhill course apart, and forgets one that no longer exists', () => {
  disk.clear();
  const save = new SaveData();
  const [, { id }] = COURSES as readonly [unknown, { id: string }];
  save.submit('86_coupe', 3200, 14, true, 0);
  save.submit('86_coupe', 1200, 60, false, 0, id);
  save.stageId = id;
  const later = new SaveData();
  assert.equal(later.stageId, id);
  assert.deepEqual(later.bestOverall(id), { bestMeters: 1200, bestTotaled: null });
  assert.deepEqual(later.bestOverall(), { bestMeters: 3200, bestTotaled: 14 });
  later.stageId = 'closed_for_winter';
  assert.equal(new SaveData().stageId, null);
});

describe('survival records', () => {
  beforeEach(() => disk.clear());

  it('keeps the best attempt and the chosen stage between visits', () => {
    const first = new SaveData();
    first.stageId = 'forty_cars';
    first.submitStage('forty_cars', attempt);
    first.submitStage('forty_cars', { ...attempt, points: 3000, cleared: 40 });
    const later = new SaveData();
    assert.equal(later.stageId, 'forty_cars');
    assert.deepEqual(later.stageRecords, { forty_cars: attempt });
  });

  it('starts clean from a save made before survival mode', () => {
    disk.set(KEY, JSON.stringify({ muted: true, records: {} }));
    const save = new SaveData();
    assert.equal(save.stageId, null);
    assert.deepEqual(save.stageRecords, {});
    assert.equal(save.muted, true);
  });

  it('drops stages and numbers that make no sense', () => {
    disk.set(KEY, JSON.stringify({
      stageId: 'moon_landing',
      stageRecords: {
        moon_landing: attempt,
        low_tide: { ...attempt, points: 'lots' },
        fourteen_buses: { ...attempt, modelId: 'tank' },
        forty_cars: { ...attempt, cleared: 99 },
      },
    }));
    const save = new SaveData();
    assert.equal(save.stageId, null);
    assert.deepEqual(save.stageRecords, { forty_cars: { ...attempt, cleared: 40 } });
  });
});
