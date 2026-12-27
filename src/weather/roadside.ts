import * as THREE from 'three';
import type { Course } from '../track/layout.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { struckModel } from '../track/models/struck.ts';
import type { StruckKind, StruckModel } from '../track/models/struck.ts';
import { hash2, lerp } from '../track/rng.ts';
import { Powder } from './powder.ts';
import { Watchers, standBeside } from './watchers.ts';
import type { Watcher } from './watchers.ts';

/** Somebody or something beside the road that has been struck already. */
export interface StruckPlan {
  s: number;
  what: StruckKind;
}

const LATERAL = 11.7;
/** On a little rise, so that the rail doesn't hide them. */
const UP_M = 1;
const SIZE: Record<StruckKind, number> = { kite: 2, golfer: 2, cow: 2.1, cactus: 0.9 };
const SEEN_M = 320;
const SMOKES_M = 170;
const PUFFS = 7;
/** Smoke for this many threads at once. */
const THREADS = 8;
/** He twitches: this often, this long, this far. */
const TWITCH = { everyS: 2.3, lastsS: 0.32, reachM: 0.05 } as const;

interface Site {
  s: number;
  mesh: THREE.Mesh;
  smoke: THREE.Vector3[];
  home: THREE.Vector3;
  /** Set for whoever can't stand still. */
  shift: THREE.Vector3 | null;
}

/** Those who were here before you. Follows from the seconds and where the car is, like everything in the weather. */
export class Roadside {
  readonly root = new THREE.Group();
  private readonly sites: Site[];
  private readonly watchers: Watchers;
  private readonly smoke: Powder;
  private readonly trash: { dispose(): void }[] = [];
  private readonly at = new THREE.Vector3();

  constructor(course: Course, plans: readonly StruckPlan[]) {
    const paint = sceneryMaterial({ name: 'landmark', vertexColors: true });
    const models = new Map<StruckKind, StruckModel>();
    const watching: Watcher[] = [];
    this.sites = plans.map(({ s, what }) => {
      const model = models.get(what) ?? struckModel(what);
      models.set(what, model);
      const mesh = new THREE.Mesh(model.geometry, paint);
      mesh.castShadow = true;
      const eyes = standBeside(course, mesh, model.eyes, s, LATERAL, UP_M, SIZE[what]);
      const shift = what === 'kite' ? new THREE.Vector3() : null;
      const world = (p: THREE.Vector3): THREE.Vector3 => p.clone().applyMatrix4(mesh.matrix);
      // Nobody who has just been hit by lightning has large pupils.
      if (eyes.length > 0) watching.push({ s, beside: LATERAL, eyes, ...(what !== 'cow' && { pupil: 0.5 }), ...(model.gaze && { gaze: world(model.gaze) }), ...(shift && { shift }) });
      this.root.add(mesh);
      return { s, mesh, smoke: model.smoke.map(world), home: mesh.position.clone(), shift };
    });
    this.watchers = new Watchers(course, watching, paint);
    this.smoke = new Powder(course.spec, PUFFS * THREADS, { lit: 0xc9c2d6, shade: 0x4a4458 });
    this.root.add(this.watchers.mesh, this.smoke.mesh);
    this.trash.push(paint, this.watchers, this.smoke, ...[...models.values()].map((model) => model.geometry));
  }

  show(carS: number, seconds: number): void {
    let threads = 0;
    for (const site of this.sites) {
      const { s, mesh, home, shift, smoke } = site;
      const apart = s - carS;
      mesh.visible = apart < SEEN_M && apart > -40;
      if (!mesh.visible) continue;
      if (shift) {
        const t = seconds % TWITCH.everyS;
        const power = t < TWITCH.lastsS ? 1 - t / TWITCH.lastsS : 0;
        shift.set(Math.sin(t * 95), Math.abs(Math.sin(t * 61)), Math.cos(t * 83)).multiplyScalar(TWITCH.reachM * power);
        mesh.position.copy(home).add(shift);
      }
      if (apart < SMOKES_M) for (const from of smoke) if (threads < THREADS) this.rise(threads++, from, seconds);
    }
    for (let i = threads * PUFFS; i < THREADS * PUFFS; i++) this.smoke.place(i, 0, -999, 0, 0, 0, 0, 0);
    this.smoke.mesh.visible = threads > 0;
    if (threads > 0) this.smoke.commit(seconds);
    this.watchers.show(carS, SEEN_M);
  }

  /** A thin thread of it, straight up and then not. */
  private rise(thread: number, from: THREE.Vector3, seconds: number): void {
    for (let i = 0; i < PUFFS; i++) {
      const seed = hash2(thread, i, 9);
      const age = (seconds * 0.3 + i / PUFFS + thread * 0.13) % 1;
      const curl = Math.sin(age * 6 + thread * 2 + seconds * 0.4) * 0.45 * age;
      this.at.set(from.x + curl, from.y + age * 2.9, from.z + curl * 0.6);
      this.smoke.place(thread * PUFFS + i, this.at.x, this.at.y, this.at.z, lerp(0.12, 0.75, Math.sqrt(age)), from.y - 5, 0.62 * (1 - age) * Math.min(1, age * 8), seed);
    }
  }

  dispose(): void {
    for (const item of this.trash) item.dispose();
    this.root.clear();
  }
}
