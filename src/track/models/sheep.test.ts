import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import type { InstancedMesh } from 'three';
import { SHEEP } from './sheep-shape.ts';
import { Flock, sheepGeometry } from './sheep.ts';
import type { SheepPlan } from './sheep.ts';

const STEP = 1 / 60;
const UPRIGHT = new Quaternion();
const ASIDE = 1.6;
/** What the shader is told about the first sheep. */
interface Seen {
  yaw: number;
  lid: number;
  slant: number;
  lean: number;
}

/** One sheep at the origin, looking along +Z, and a car. */
class Moor {
  readonly flock: Flock;
  readonly baas: number[] = [];
  now = 0;
  private readonly at = new Vector3(0, SHEEP.halfHeight, 0);

  constructor(plan: Partial<SheepPlan> = {}) {
    this.flock = new Flock([{ who: 'ewe', ...plan }]);
    this.flock.onBaa = () => void this.baas.push(this.now);
    this.flock.sync(0, this.at, UPRIGHT);
  }

  put(x: number, y: number, z: number, tippedBy = 0): void {
    this.flock.sync(0, this.at.set(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tippedBy));
  }

  look(seconds: number, car: Vector3): Seen {
    this.now = seconds;
    this.flock.update(seconds, car);
    const [near, far] = this.flock.root.children as InstancedMesh[];
    const { attributes } = (near!.count ? near! : far!).geometry;
    // Head and eyes together.
    return { yaw: attributes['iHead']!.getX(0) + attributes['iGaze']!.getX(0), lid: attributes['iEyes']!.getX(0), slant: attributes['iEyes']!.getZ(0), lean: attributes['iGaze']!.getZ(0) };
  }

  /** A car goes by at 30 m/s and is level with the sheep after 4 seconds. */
  pass(from = 0, to = 8): { t: number; seen: Seen }[] {
    const out: { t: number; seen: Seen }[] = [];
    for (let i = Math.round(from / STEP); i * STEP < to; i++) out.push({ t: i * STEP - 4, seen: this.look(i * STEP, new Vector3(ASIDE, 0.6, 30 * (4 - i * STEP))) });
    return out;
  }
}

describe('sheep', () => {
  it('watch the car all the way, and blink once, slowly, just before it arrives', () => {
    const seen = new Moor().pass();
    const rest = seen[60]!.seen.lid;
    for (const { t, seen: { yaw } } of seen) if (t > -3.5 && t < -0.3) assert.ok(Math.abs(yaw - Math.atan2(ASIDE, -30 * t)) < 0.12, `looks away at ${t}`);
    const shut = seen.filter(({ seen: { lid } }) => lid < rest - 0.1);
    assert.ok(shut[0]!.t > -1.4 && shut.at(-1)!.t < -0.3, `${shut[0]!.t} to ${shut.at(-1)!.t}`);
    assert.ok(Math.abs(shut.length * STEP - (shut.at(-1)!.t - shut[0]!.t)) < 2 * STEP, 'more than one blink');
    assert.ok(shut.length * STEP > 0.5, 'a slow one');
    assert.ok(Math.min(...shut.map(({ seen: { lid } }) => lid)) < -1.1);
  });

  it('keep looking over the same shoulder when the road bends behind them', () => {
    const moor = new Moor();
    moor.pass();
    for (let t = 8; t < 12; t += STEP) {
      const { yaw } = moor.look(t, new Vector3(ASIDE - (t - 8) * 8, 0.6, -120));
      assert.ok(yaw > 2, `turned round to ${yaw} at ${t}`);
    }
  });

  it('lean aside too late, away from the car', () => {
    const seen = new Moor().pass();
    const early = seen.filter(({ t }) => t < -0.15);
    assert.ok(early.every(({ seen: { lean } }) => Math.abs(lean) < 1e-6));
    const late = Math.min(...seen.map(({ seen: { lean } }) => lean));
    assert.ok(late * SHEEP.halfHeight * 2 < -0.15 && late * SHEEP.halfHeight * 2 > -0.26, `${late}`);
  });

  /** Hit after a second, up in the air, on its feet again after three, with the car waiting 6 m to the left. */
  const hit = (moor: Moor, from = 0, to = 7): Seen[] => {
    const car = new Vector3(-6, 0.6, 0);
    const out: Seen[] = [];
    for (let i = Math.round(from / STEP); i * STEP < to; i++) {
      const u = Math.min(1, Math.max(0, (i * STEP - 1) / 2));
      moor.put(0, SHEEP.halfHeight + 3 * u * (1 - u), -2 * u, u * Math.PI * 2);
      out.push(moor.look(i * STEP, car));
    }
    return out;
  };

  it('do nothing for a moment after a hit, then turn to you, crossly', () => {
    const seen = hit(new Moor());
    const at = (t: number): Seen => seen[Math.round(t / STEP)]!;
    assert.ok(Math.abs(at(3.7).yaw) < 0.05 && at(3.7).slant === 0, 'a beat of nothing');
    assert.ok(at(6.5).yaw < -1.2 && at(6.5).slant > 0.45, `then ${at(6.5).yaw}`);
  });

  it('say so once, half a second late', () => {
    const moor = new Moor();
    hit(moor);
    assert.equal(moor.baas.length, 1);
    assert.ok(moor.baas[0]! > 1.5 && moor.baas[0]! < 1.8, `${moor.baas[0]}`);
  });

  it('stay calm if all they did was jump', () => {
    const moor = new Moor({ isLeaper: true });
    const car = new Vector3(0, 0.6, 20);
    for (let i = 0; i < 240; i++) {
      const u = Math.min(1, i / 120);
      moor.put(-8 * u, SHEEP.halfHeight + 12 * u * (1 - u), 0);
      assert.equal(moor.look(i * STEP, car).slant, 0);
    }
    assert.equal(moor.baas.length, 0);
  });

  it('keep their eyes on the road when driving', () => {
    for (const { seen: { yaw, lean } } of new Moor({ isDriving: true }).pass()) assert.ok(yaw === 0 && lean === 0);
  });

  it('look the same when the run is played again', () => {
    const moor = new Moor();
    const live = hit(moor);
    // Back into the middle, as a replay does, and on from there.
    const again = hit(moor, 3.5);
    const offset = live.length - again.length;
    for (const i of [40, 90, 180]) {
      assert.ok(Math.abs(again[i]!.slant - live[offset + i]!.slant) < 1e-9, `slant at ${i}`);
      assert.ok(Math.abs(again[i]!.yaw - live[offset + i]!.yaw) < 0.06, `yaw at ${i}`);
    }
  });

  it('are drawn simply when far away, and not at all in the fog', () => {
    const { flock } = new Moor({ who: 'boss' });
    const [near, far, horns] = flock.root.children as InstancedMesh[];
    const counts = (range: number): number[] => {
      flock.update(range, new Vector3(0, 0, range));
      return [near!.count, far!.count, horns!.count];
    };
    assert.deepEqual([20, 90, 400].map(counts), [[1, 0, 1], [0, 1, 1], [0, 0, 0]]);
    const triangles = (g: ReturnType<typeof sheepGeometry>): number => g.index!.count / 3;
    assert.ok(triangles(sheepGeometry()) < 760 && triangles(sheepGeometry(true)) < 280);
  });

  it('allow for whoever they stand on until they have moved', () => {
    const moor = new Moor({ isOnTop: true });
    const [left, right] = [new Vector3(), new Vector3()];
    moor.look(1, new Vector3(0, 0, 30));
    moor.flock.eyes(0, left, right);
    const low = left.y;
    moor.put(1, SHEEP.halfHeight, 0);
    moor.look(100, new Vector3(1, 0, 30));
    moor.flock.eyes(0, left, right);
    assert.ok(Math.abs(left.y - low - 0.13) < 0.02, `${left.y - low}`);
    assert.ok(left.x < right.x);
  });
});
