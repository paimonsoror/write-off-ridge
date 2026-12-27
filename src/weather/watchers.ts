import * as THREE from 'three';
import type { Course } from '../track/layout.ts';
import type { OpenEye } from '../track/models/people.ts';
import { clamp, smoothstep } from '../track/rng.ts';

/** Pupils follow you no further than an eye can turn, metres up and down the road at arm's length from it. */
const REACH = { before: 16, after: 13 } as const;
const PUPIL = 0.38;
/** What somebody was looking at before you came along loses its interest over this distance. */
const NOTICES_M = [75, 48] as const;

export interface Watcher {
  s: number;
  /** Metres to the right of the middle of the road. */
  beside: number;
  /** In the world. */
  eyes: readonly OpenEye[];
  /** Pupils as a share of the usual size: small for whoever has had a shock. */
  pupil?: number;
  /** What they are looking at until you turn up. */
  gaze?: THREE.Vector3;
  /** How far they have jumped, for those who do. */
  shift?: THREE.Vector3;
}

interface Eye extends OpenEye {
  who: Watcher;
}

/** The pupils of people beside the road. They have seen a lot, and now they have seen you. One draw call. */
export class Watchers {
  readonly mesh: THREE.InstancedMesh;
  private readonly course: Course;
  private readonly eyes: Eye[];
  private readonly look = new THREE.Vector3();
  private readonly other = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  constructor(course: Course, watchers: readonly Watcher[], paint: THREE.Material) {
    this.course = course;
    this.eyes = watchers.flatMap((who) => who.eyes.map((eye) => ({ ...eye, who })));
    const ball = new THREE.SphereGeometry(1, 14, 10);
    ball.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ball.getAttribute('position').count * 3).fill(0.012), 3));
    this.mesh = new THREE.InstancedMesh(ball, paint, Math.max(1, this.eyes.length));
    this.mesh.frustumCulled = false;
  }

  show(carS: number, seenM: number): void {
    const { line } = this.course;
    const deck = line.surfaceY(carS);
    let n = 0;
    for (const { at, radius, who } of this.eyes) {
      if (Math.abs(who.s - carS) > seenM) continue;
      const h = line.heading(who.s);
      const along = clamp(carS - who.s, -REACH.before, REACH.after);
      this.look.set(Math.sin(h) * along - Math.cos(h) * who.beside, deck + 1 - at.y, -Math.cos(h) * along - Math.sin(h) * who.beside).normalize();
      if (who.gaze) {
        const noticed = smoothstep((NOTICES_M[0] - Math.abs(who.s - carS)) / (NOTICES_M[0] - NOTICES_M[1]));
        this.look.lerp(this.other.copy(who.gaze).sub(at).normalize(), 1 - noticed).normalize();
      }
      const pupil = radius * PUPIL * (who.pupil ?? 1);
      this.turn.setFromUnitVectors(Z, this.look);
      this.at.copy(at).addScaledVector(this.look, radius * 0.96);
      if (who.shift) this.at.add(who.shift);
      this.mesh.setMatrixAt(n++, this.matrix.compose(this.at, this.turn, this.size.set(pupil, pupil, pupil * 0.3)));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

const Z = new THREE.Vector3(0, 0, 1);

/** Stands a model beside the road: its +Z toward the road, its +X toward whoever is coming. Its eyes come along. */
export function standBeside(course: Course, mesh: THREE.Object3D, eyes: readonly OpenEye[], s: number, lateral: number, up: number, size: number): OpenEye[] {
  const { tangent, right, up: normal } = course.line.frame(s);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().copy(tangent).negate(), new THREE.Vector3().copy(normal), new THREE.Vector3().copy(right).negate()));
  mesh.position.copy(course.line.point(s, lateral, up));
  mesh.scale.setScalar(size);
  mesh.updateMatrix();
  return eyes.map(({ at, radius }) => ({ at: at.clone().applyMatrix4(mesh.matrix), radius: radius * size }));
}
