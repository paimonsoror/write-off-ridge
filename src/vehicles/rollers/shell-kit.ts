import type { Livery } from '../materials.ts';
import type { V3 } from '../mesh/geo.ts';
import { PartBuilder } from '../mesh/part-builder.ts';
import { joinParts } from '../rides/skin.ts';
import type { SkinData, SkinPart, Weigh } from '../rides/skin.ts';

/**
 * Rollers are modelled about the middle of their axle, which is X. Ahead is -Z. An angle on a roller is counted from
 * its lowest point, forward and up: 0 is the bottom, a quarter turn is the front.
 */
export const onRim = (angle: number, radius: number, x = 0): V3 => [x, -Math.cos(angle) * radius, -Math.sin(angle) * radius];
export const angleOf = (y: number, z: number): number => Math.atan2(-z, -y);
export const TAU = Math.PI * 2;

/** A machine as it leaves the workshop. */
export interface Shell {
  skin: SkinData;
  bones: ReadonlyMap<string, number>;
  /** Vertices of each bone, first and one past the last. */
  ranges: ReadonlyMap<string, readonly [from: number, to: number]>;
  livery: Livery;
  /** The drawn sheet reaches this far ahead and behind. */
  sheet: number;
  /** What flies off when it is hit. */
  chips: readonly number[];
}

/** Builds a machine piece by piece. Whatever can move or come off gets a bone. */
export class ShellKit {
  private readonly names = new Map<string, number>();
  private readonly parts: { b: PartBuilder; bone: number | Weigh; name: string }[] = [];

  bone(name: string): number {
    let i = this.names.get(name);
    if (i === undefined) this.names.set(name, (i = this.names.size));
    return i;
  }

  /** `weigh` shares the piece between bones; it still counts as part of `name`. */
  on(name: string, weigh?: Weigh): PartBuilder {
    const b = new PartBuilder();
    this.parts.push({ b, bone: weigh ?? this.bone(name), name });
    this.bone(name);
    return b;
  }

  finish(livery: Livery, chips: readonly number[], sheet = 1): Shell {
    // Pieces of one bone lie next to each other, so that a bone is a range.
    const order = [...this.names.keys()];
    const parts = this.parts.filter(({ b }) => !b.isEmpty).sort((p, q) => order.indexOf(p.name) - order.indexOf(q.name));
    const ranges = new Map<string, [number, number]>();
    let at = 0;
    const made: SkinPart[] = parts.map(({ b, bone, name }) => {
      const data = b.build();
      const count = data.position.length / 3;
      const range = ranges.get(name);
      if (range) range[1] = at + count;
      else ranges.set(name, [at, at + count]);
      at += count;
      return { data, bone };
    });
    return { skin: joinParts(made), bones: this.names, ranges, livery, sheet, chips };
  }
}
