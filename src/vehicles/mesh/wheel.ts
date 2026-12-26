import { lerp } from './geo.ts';
import type { V3 } from './geo.ts';
import { PartBuilder, place } from './part-builder.ts';
import type { PartData } from './part-builder.ts';
import { S, surf } from './surfaces.ts';
import type { Surf } from './surfaces.ts';

export interface WheelDef {
  radius: number;
  width: number;
  /** Rim radius as a share of the tyre radius. */
  rim: number;
  spokes: number;
  /** Spoke half width at the hub and rim, metres. */
  spokeHub: number;
  spokeRim: number;
  /** Spoke face position: distance in from the outer lip at hub and rim. */
  dishHub: number;
  dishRim: number;
  spoke: Surf;
  lip: Surf;
  hub: Surf;
  hubRadius: number;
  /** Two bars per spoke. */
  twin?: boolean;
  /** Off-road tread blocks. */
  knobs?: boolean;
  /** Plain steel wheel with a domed cap instead of spokes. */
  cap?: Surf;
  bolts?: boolean;
  /** Coloured stripe on the sidewall. */
  sidewall?: Surf;
  segments?: number;
}

/** Wheel centred on the origin, axle along X, outer face toward +X. */
export function buildWheel(d: WheelDef): PartData {
  const b = new PartBuilder();
  const n = d.segments ?? 26;
  const w = d.width / 2;
  const R = d.radius;
  const rim = R * d.rim;
  b.within(place([0, 0, 0], 0, Math.PI / 2, 0), () => {
    const wall = (R - rim) * 0.45;
    const tread = d.knobs ? R - 0.022 : R;
    const sh = Math.min(0.03, d.width * 0.14);
    b.lathe([[-w + 0.022, rim - 0.006], [-w, rim + wall], [-w + 0.006, tread - sh * 0.9], [-w + sh, tread]], n, S.tyreWall);
    b.casts = d.knobs !== true;
    const groove = w * 0.32;
    b.lathe(
      d.knobs
        ? [[-w + sh, tread], [w - sh, tread]]
        : [[-w + sh, R], [-groove - 0.007, R], [-groove, R - 0.009], [-groove + 0.007, R], [groove - 0.007, R], [groove, R - 0.009], [groove + 0.007, R], [w - sh, R]],
      n,
      S.tyre,
    );
    b.casts = true;
    b.lathe(
      [[w - sh, tread], [w - 0.006, tread - sh * 0.9], [w, rim + wall], [w - 0.012, rim + wall * 0.42], [w - 0.022, rim - 0.006]],
      n,
      (r) => (r === 2 && d.sidewall ? d.sidewall : S.tyreWall),
    );
    if (d.knobs) b.lathe([[-w + 0.01, R - 0.012], [w - 0.01, R - 0.012]], 14, S.tyre);
    b.casts = false;
    if (d.knobs) {
      const count = 17;
      for (let i = 0; i < count; i++) {
        for (const side of [-1, 0, 1]) {
          const a = ((i + (side === 0 ? 0.5 : 0)) / count) * Math.PI * 2;
          const len = ((Math.PI * 2 * R) / count) * (side === 0 ? 0.5 : 0.56);
          b.within(place([Math.cos(a) * (R - 0.018), Math.sin(a) * (R - 0.018), side * w * 0.66], 0, 0, a), () => {
            const [hx, hy, hz] = [0.019, len / 2, w * (side === 0 ? 0.36 : 0.3)];
            const top = (y: number, z: number): V3 => [hx, y * 0.86, z * 0.9];
            const foot = (y: number, z: number): V3 => [-hx, y, z];
            const out = { out: [-0.05, 0, 0] as V3 };
            b.quad(top(-hy, -hz), top(hy, -hz), top(hy, hz), top(-hy, hz), S.tyre, out);
            for (const [y0, z0, y1, z1] of [[-hy, -hz, hy, -hz], [hy, -hz, hy, hz], [hy, hz, -hy, hz], [-hy, hz, -hy, -hz]] as const)
              b.quad(foot(y0, z0), foot(y1, z1), top(y1, z1), top(y0, z0), S.tyre, out);
          });
        }
      }
    }

    // Rim: lip, barrel, and a dark back so you never see through to the far side.
    b.lathe([[w - 0.012, rim + 0.004], [w - 0.004, rim - 0.006], [w - 0.012, rim - 0.02]], n, d.lip);
    b.casts = true;
    b.lathe([[w - 0.012, rim - 0.02], [-w * 0.2, rim - 0.034]], n, d.lip.metal > 0.8 ? S.steel : d.lip);
    b.lathe([[-w * 0.2, rim - 0.034], [-w * 0.2, 0]], n, S.well);
    b.lathe([[-w + 0.022, rim - 0.006], [-w + 0.03, rim - 0.02], [-w * 0.3, rim - 0.03]].reverse() as [number, number][], n, S.darkSteel, false);
    b.lathe([[-w * 0.35, 0], [-w * 0.35, rim - 0.02]], n, S.under);
    b.casts = false;

    const lipZ = w - 0.012;
    if (d.cap) {
      b.lathe([[lipZ - d.dishRim, rim - 0.022], [lipZ - d.dishRim - 0.012, rim * 0.72], [lipZ - d.dishHub, rim * 0.56]], n, d.spoke);
      b.lathe([[lipZ - d.dishHub, rim * 0.6], [lipZ - d.dishHub + 0.02, rim * 0.54], [lipZ - d.dishHub + 0.034, rim * 0.3], [lipZ - d.dishHub + 0.038, 0]].map((p) => p as [number, number]), n, d.cap);
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        b.box([Math.cos(a) * rim * 0.8, Math.sin(a) * rim * 0.8, lipZ - d.dishRim - 0.003], [0.02, 0.05, 0.008], S.well, { rz: a });
      }
      return;
    }

    // Brake disc glows through the spokes when hot.
    const zd = -w * 0.02;
    b.lathe([[zd, rim * 0.8], [zd, rim * 0.34]], n, S.disc);
    b.lathe([[zd, rim * 0.34], [zd + 0.02, rim * 0.3], [zd + 0.02, 0]], 12, S.darkSteel);

    const zHub = lipZ - d.dishHub;
    const zRim = lipZ - d.dishRim;
    const bars = d.twin ? [-1, 1] : [0];
    for (let i = 0; i < d.spokes; i++) {
      const a = ((i + 0.25) / d.spokes) * Math.PI * 2;
      for (const bar of bars) {
        const spread = d.twin ? (Math.PI * 2) / d.spokes / 4.6 : 0;
        b.within(place([0, 0, 0], 0, 0, a), () => {
          const r0 = d.hubRadius * 0.75;
          const r1 = rim - 0.024;
          const steps = 3;
          const ring = (k: number): V3[] => {
            const t = k / steps;
            const r = lerp(r0, r1, t);
            const c = Math.tan(bar * spread * t) * r + bar * d.spokeHub * (1 - t);
            const hw = lerp(d.spokeHub, d.spokeRim, t);
            const z = lerp(zHub, zRim, t * t * 0.35 + t * 0.65);
            const depth = 0.03;
            return [[r, c - hw, z - depth], [r, c - hw * 0.72, z], [r, c + hw * 0.72, z], [r, c + hw, z - depth]];
          };
          for (let k = 0; k < steps; k++) {
            const [p, q] = [ring(k), ring(k + 1)];
            const mid: V3 = [(p[0]![0] + q[0]![0]) / 2, (p[0]![1] + p[3]![1] + q[0]![1] + q[3]![1]) / 4, -0.2];
            for (let j = 0; j < 3; j++) b.quad(p[j]!, p[j + 1]!, q[j + 1]!, q[j]!, d.spoke, { out: mid });
          }
        });
      }
    }
    b.lathe([[zHub - 0.03, d.hubRadius], [zHub + 0.004, d.hubRadius * 0.96], [zHub + 0.012, d.hubRadius * 0.8], [zHub + 0.012, d.hubRadius * 0.42]], 14, d.spoke);
    b.lathe([[zHub + 0.012, d.hubRadius * 0.42], [zHub + 0.022, d.hubRadius * 0.36], [zHub + 0.022, 0]], 10, d.hub);
    if (d.bolts) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        b.box([Math.cos(a) * (rim - 0.012), Math.sin(a) * (rim - 0.012), w - 0.002], [0.016, 0.016, 0.012], S.darkSteel, { rz: a });
      }
    }
  });
  return b.build();
}

/** Unit-length ribbed strut along +Y; instanced for springs and suspension arms. */
export function buildStrut(accent: number): PartData {
  const b = new PartBuilder();
  const coil = surf(accent, 0.5, 0.1, 0.3);
  b.within(place([0, 0, 0], -Math.PI / 2), () => {
    const rows: [number, number][] = [[0, 0.4]];
    const turns = 7;
    for (let i = 0; i < turns; i++) rows.push([0.12 + (i / turns) * 0.7, 0.62], [0.12 + ((i + 0.5) / turns) * 0.7, 1]);
    rows.push([0.82, 0.62], [0.84, 0.4], [1, 0.4]);
    b.lathe(rows, 7, (r) => (r === 0 || r >= rows.length - 2 ? S.steel : coil));
  });
  return b.build();
}
