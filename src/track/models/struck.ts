import type * as THREE from 'three';
import { merge } from '../props.ts';
import { cactusGeometry } from './cactus.ts';
import { HEAD_Y, V, box, egg, eyePair, person, rod } from './people.ts';
import type { OpenEye, Part } from './people.ts';

/** Everything that lightning has already been to. */
export type StruckKind = 'kite' | 'golfer' | 'cow' | 'cactus';

/** Origin on the ground, the road toward +Z, and whoever is coming comes from +X. */
export interface StruckModel {
  geometry: THREE.BufferGeometry;
  eyes: OpenEye[];
  /** Where it still smokes. */
  smoke: THREE.Vector3[];
  /** What it can't stop looking at, if it isn't you. */
  gaze?: THREE.Vector3;
}

const SOOT = 0x1d1a20;
const SAND = 0xb07a5c;
/** From straight across the road toward whoever is coming. */
const TURN = 0.7;

const mound = (rx: number, rz: number): Part => egg(0, -0.5, 0, rx, 0.52, rz, SAND, 14);
const turned = (parts: readonly Part[], angle: number): Part[] => parts.map((part) => part.rotateY(angle));
const eyesTurned = (eyes: readonly OpenEye[], angle: number): OpenEye[] => eyes.map(({ at, radius }) => ({ at: at.clone().applyAxisAngle(V(0, 1, 0), angle), radius }));

/** Every hair for itself, and all of them away from him. */
function onEnd(tone: number): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i < 26; i++) {
    const up = 0.12 + 0.88 * ((i * 0.618) % 1);
    const a = i * 2.4;
    const flat = Math.sqrt(1 - up * up);
    const way = V(Math.cos(a) * flat, up, Math.sin(a) * flat * 0.85 - 0.12);
    const root = V(0, HEAD_Y + 0.02, -0.03);
    parts.push(rod(root.clone().addScaledVector(way, 0.22), root.clone().addScaledVector(way, 0.5 + 0.16 * ((i * 0.37) % 1)), 0.045, tone, 0.004));
  }
  return parts;
}

/** A line through points, as bent as the thing that did it. */
const bent = (points: readonly THREE.Vector3[], radius: number, tone: number): Part[] => points.slice(1).map((p, i) => rod(points[i]!, p, radius, tone));

/** He was asked whether it strikes twice. The string is still standing. */
function kite(): StruckModel {
  const { parts, eyes } = person({ wide: 1, coat: 0x3f74c4, skin: 0xf0b98e, lid: 0 });
  const hand = V(0.52, 1.72, 0.2);
  const line = [hand, V(0.3, 2.35, 0.1), V(0.95, 2.75, 0.05), V(0.62, 3.4, 0), V(1.3, 3.85, 0), V(1.05, 4.5, 0)];
  const middle = V(1.15, 5.3, 0);
  const [top, bottom, left, right] = [V(1.25, 6.15, 0), V(1.05, 4.5, 0), V(0.5, 5.45, 0), V(1.85, 5.3, 0)];
  const all = [
    ...parts, ...onEnd(0x5a3a26),
    // What is left of his tie, and of the coat.
    box(0, 1.12, 0.24, 0.05, 0.13, 0.03, 0xe2382c), egg(-0.2, 0.62, 0.2, 0.12, 0.17, 0.1, SOOT, 8), egg(0.22, 0.4, 0.16, 0.13, 0.12, 0.12, SOOT, 8),
    rod(V(0.2, 1.12, 0.08), hand, 0.07, 0x3f74c4), egg(hand.x, hand.y, hand.z, 0.09, 0.09, 0.09, 0xf0b98e, 8),
    ...bent(line, 0.026, 0xfff0c4),
    rod(top, bottom, 0.035, SOOT), rod(left, right, 0.035, SOOT), rod(top, left, 0.02, SOOT), rod(left, bottom, 0.02, SOOT), rod(right, top, 0.02, SOOT),
    // One corner of it is still a kite.
    box(0.98, 5.62, 0, 0.17, 0.17, 0.012, 0xffc62e), box(1.4, 5.5, 0, 0.15, 0.12, 0.012, 0xe2382c), box(1.4, 5.15, 0, 0.1, 0.09, 0.012, 0x8a2a22),
  ];
  return { geometry: merge([mound(1.7, 1.2), ...turned(all, TURN)]), eyes: eyesTurned(eyes, TURN), smoke: [V(0, 2.1, 0), middle.applyAxisAngle(V(0, 1, 0), TURN), V(0.2, 0.7, 0.2)] };
}

/** Halfway through the best swing of his life. The ball is still there. */
function golfer(): StruckModel {
  const { parts, eyes } = person({ wide: 1.18, coat: 0xf2c14e, skin: 0xd99a74, lid: 0 });
  const hands = V(-0.42, 1.62, 0.22);
  const club = [hands, V(-0.1, 2.05, 0.1), V(-0.62, 2.35, 0), V(-0.2, 2.8, -0.1), V(-0.55, 3.2, -0.1)];
  const tartan = [0.42, 0.6, 0.78].map((y) => rod(V(0, y, 0), V(0, y + 0.05, 0), 0.37 - 0.1 * y, 0x2f7a4a));
  const bag = V(-1.15, 0, -0.1);
  const all = [
    ...parts, ...tartan, ...onEnd(0xd8d2c8),
    ...[-0.22, 0.2].map((x) => rod(V(x, 1.12, 0.1), hands, 0.07, 0xf2c14e)), egg(hands.x, hands.y, hands.z, 0.11, 0.11, 0.11, 0xfaf6ea, 8),
    ...bent(club, 0.03, 0xcfd6dc), box(-0.68, 3.24, -0.1, 0.16, 0.06, 0.05, 0x8d98a4),
    // His cap has not come down yet either.
    egg(0.05, 2.62, -0.02, 0.3, 0.1, 0.3, 0x2f7a4a, 14), egg(0.05, 2.58, 0.26, 0.17, 0.03, 0.14, 0x2f7a4a, 10),
    rod(V(0.62, 0, 0.35), V(0.62, 0.16, 0.35), 0.022, 0xe2382c), egg(0.62, 0.22, 0.35, 0.075, 0.075, 0.075, 0xffffff, 10),
    rod(bag, V(bag.x - 0.12, 0.95, bag.z), 0.19, 0xb0402c), ...[-0.1, 0, 0.1].map((x) => rod(V(bag.x - 0.1 + x, 0.9, bag.z), V(bag.x - 0.16 + x * 2, 1.3 + x, bag.z), 0.025, 0xcfd6dc)),
  ];
  return { geometry: merge([mound(1.9, 1.2), ...turned(all, 0.55)]), eyes: eyesTurned(eyes, 0.55), smoke: [V(0, 2.1, 0), V(-0.5, 3.3, -0.1)] };
}

/** There used to be two of them. */
function cow(): StruckModel {
  const [white, black, pink] = [0xf6f0e4, 0x2b2730, 0xe9a0a0];
  const x = -1.35;
  const face = eyePair(0.12, 0.2, white, 1.05, 0.9);
  const skull = V(x + 1.12, 1.38, 0);
  const head = [
    egg(0, 0, 0, 0.25, 0.28, 0.32, white, 14), egg(0, -0.16, 0.3, 0.2, 0.15, 0.17, pink, 12), egg(-0.07, -0.13, 0.46, 0.03, 0.04, 0.02, 0x8a4a50, 6), egg(0.07, -0.13, 0.46, 0.03, 0.04, 0.02, 0x8a4a50, 6),
    ...[-1, 1].flatMap((side) => [rod(V(side * 0.17, 0.2, -0.08), V(side * 0.33, 0.5, -0.06), 0.055, 0xf0dcae, 0.012), egg(side * 0.37, 0.08, -0.08, 0.17, 0.07, 0.05, black, 8)]),
    ...face.parts,
  ];
  const body = [
    egg(x, 1.05, 0, 0.95, 0.5, 0.46, white, 16), egg(x - 0.35, 1.2, 0.2, 0.36, 0.3, 0.3, black, 12), egg(x + 0.38, 1.02, 0.27, 0.3, 0.27, 0.23, black, 12), egg(x + 0.1, 1.4, -0.12, 0.34, 0.17, 0.26, black, 12), egg(x + 0.8, 1.22, 0, 0.36, 0.26, 0.24, white, 12),
    ...[-0.55, 0.5].flatMap((along) => [-0.24, 0.24].flatMap((side) => [rod(V(x + along, 0.75, side), V(x + along, 0.1, side), 0.11, white, 0.085), rod(V(x + along, 0.13, side), V(x + along, 0, side), 0.1, black)])),
    egg(x - 0.3, 0.62, 0, 0.2, 0.15, 0.17, pink, 10), rod(V(x - 0.93, 1.2, 0), V(x - 1.12, 0.55, 0.05), 0.03, white), egg(x - 1.13, 0.5, 0.05, 0.06, 0.12, 0.06, black, 8),
  ];
  const at = V(1.5, 0.05, 0.1);
  /** The other one, as she was last seen: flat, and black. */
  const flat = (dx: number, dz: number, rx: number, rz: number): Part => egg(at.x + dx, at.y, at.z + dz, rx, 0.03, rz, SOOT, 12);
  const shadow = [
    flat(0, 0, 0.92, 0.42), flat(-1, -0.36, 0.34, 0.24), flat(-1.05, -0.68, 0.07, 0.2), flat(-0.75, -0.62, 0.07, 0.17),
    ...[-0.6, -0.36, 0.34, 0.6].map((dx) => flat(dx, 0.55, 0.09, 0.36)), flat(1, 0.1, 0.06, 0.36),
    // Her bell.
    egg(at.x - 0.72, 0.17, at.z - 0.18, 0.15, 0.17, 0.15, 0xf4b52e, 12), rod(V(at.x - 0.72, 0.3, at.z - 0.18), V(at.x - 0.66, 0.38, at.z - 0.18), 0.035, 0x8a5a34),
  ];
  for (const part of head) part.rotateX(0.28).rotateY(Math.PI / 2).translate(skull.x, skull.y, skull.z);
  const eyes = face.eyes.map(({ at: p, radius }) => ({ at: p.applyAxisAngle(V(1, 0, 0), 0.28).applyAxisAngle(V(0, 1, 0), Math.PI / 2).add(skull), radius }));
  return { geometry: merge([mound(3.3, 1.5), ...body, ...head, ...shadow]), eyes, smoke: [at.clone().add(V(-0.3, 0.1, 0)), at.clone().add(V(0.5, 0.1, 0.1))], gaze: at };
}

/** It put its hands up as well. */
function cactus(): StruckModel {
  const ember = (x: number, y: number, r: number): Part => egg(x, y, 0, r, r * 0.45, r, 0xff7a2e, 10);
  const parts = [cactusGeometry('near', [0x0f0d12, 0x4c4248]), ember(0, 7.86, 0.3), ember(1.8, 5.86, 0.2), ember(-1.52, 7.02, 0.19), mound(1.3, 1.1)];
  return { geometry: merge(parts), eyes: [], smoke: [V(0, 7.9, 0), V(1.8, 5.9, 0), V(-1.52, 7.1, 0)] };
}

const MODELS: Record<StruckKind, () => StruckModel> = { kite, golfer, cow, cactus };

export const struckModel = (kind: StruckKind): StruckModel => MODELS[kind]();
