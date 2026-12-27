import * as THREE from 'three';
import type { DamageZone } from '../../shared/contract.ts';
import type { PartName } from '../mesh/kit.ts';
import type { DentableMesh } from './dents.ts';

export interface PanelRule {
  /** Damage zone whose running total also wears this panel's fixings, and by how much. */
  zone: DamageZone;
  share: number;
  /** Totaled-% points of nearby damage before it works loose, and before it leaves. */
  loose: number;
  gone: number;
}

export const PANEL_RULES: Partial<Record<PartName, PanelRule>> = {
  hood: { zone: 'front', share: 0.85, loose: 8, gone: 27 },
  bumperF: { zone: 'front', share: 0.8, loose: 5, gone: 15 },
  bumperR: { zone: 'rear', share: 0.8, loose: 5, gone: 14 },
  doorR: { zone: 'right', share: 0.8, loose: 8, gone: 21 },
  doorL: { zone: 'left', share: 0.8, loose: 8, gone: 21 },
  trunk: { zone: 'rear', share: 0.8, loose: 7, gone: 20 },
  spoiler: { zone: 'rear', share: 0.7, loose: 5, gone: 12 },
  mirrorR: { zone: 'right', share: 0.8, loose: 2.2, gone: 5 },
  mirrorL: { zone: 'left', share: 0.8, loose: 2.2, gone: 5 },
};

const turn = new THREE.Quaternion();
const offset = new THREE.Vector3();

/** A bolted-on part: fixed, then swinging on what is left of its mounts, then airborne. */
export class Panel<Name extends string = PartName> {
  readonly name: Name;
  readonly dent: DentableMesh;
  readonly rule: PanelRule;
  readonly pivot = new THREE.Vector3();
  readonly axis = new THREE.Vector3(1, 0, 0);
  /** Angle limits; `max` may be negative when the panel opens that way. */
  max = 1;
  /** How far it hangs open at rest once loose, as a share of `max`. */
  sag = 0.2;
  stress = 0;
  /** Which side has taken more, signed. */
  lean = 0;
  isLoose = false;
  /** Its fixings have failed; it leaves at the next good bump. */
  isDue = false;
  isGone = false;
  /** Share of `max` it may open to, less while it would fill the driver's view. */
  reach = 1;
  angle = 0;
  private speed = 0;

  constructor(name: Name, dent: DentableMesh, rule: PanelRule) {
    this.name = name;
    this.dent = dent;
    this.rule = rule;
  }

  get mesh(): THREE.Mesh {
    return this.dent.mesh;
  }

  kick(amount: number): void {
    if (this.isLoose) this.speed += amount * Math.sign(this.max);
  }

  /** `draft` 0..1 lifts lids in the airflow, `sway` pushes doors about. */
  swing(dt: number, time: number, draft: number, sway: number): void {
    if (!this.isLoose || this.isGone) return;
    const dir = Math.sign(this.max);
    const span = Math.abs(this.max) * this.reach;
    const open = this.angle * dir;
    const slack = Math.min(1, this.stress / this.rule.gone);
    const rest = span * Math.min(1, this.sag * (0.5 + slack) + draft * slack * 0.7);
    const flutter = draft * span * 9 * Math.sin(time * 31 + this.pivot.x * 5) * Math.sin(time * 13.7);
    let v = this.speed * dir;
    v += ((rest - open) * 46 + flutter + sway) * dt;
    v *= 1 - Math.min(0.9, dt * 4.5);
    let next = open + v * dt;
    if (next < 0) {
      next = 0;
      v = Math.abs(v) * 0.4;
    } else if (next > span) {
      next = span;
      v = -Math.abs(v) * 0.3;
    }
    this.speed = v * dir;
    this.angle = next * dir;
    this.pose();
  }

  /** Jump to the resting pose, for stills and the garage. */
  settle(): void {
    if (!this.isLoose || this.isGone) return;
    this.angle = this.max * this.sag * (0.5 + Math.min(1, this.stress / this.rule.gone));
    this.speed = 0;
    this.pose();
  }

  private pose(): void {
    turn.setFromAxisAngle(this.axis, this.angle);
    this.mesh.quaternion.copy(turn);
    offset.copy(this.pivot).applyQuaternion(turn);
    this.mesh.position.copy(this.pivot).sub(offset);
  }

  reset(): void {
    this.stress = this.lean = this.angle = this.speed = 0;
    this.isLoose = this.isDue = this.isGone = false;
    this.mesh.position.set(0, 0, 0);
    this.mesh.quaternion.identity();
    this.mesh.scale.set(1, 1, 1);
  }
}
