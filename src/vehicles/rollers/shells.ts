import type { RollerModelId } from '../../shared/roller-catalog.ts';
import { ballShell } from './ball-shell.ts';
import type { BallShell } from './ball-shell.ts';
import type { Shell } from './shell-kit.ts';
import { tireShell } from './tire-shell.ts';
import { wheelShell } from './wheel-shell.ts';

const BUILD = { hamster_wheel: wheelShell, hamster_ball: ballShell, giant_tire: tireShell } as const;
const built = new Map<RollerModelId, Shell>();

/** Built once, and shared by every view of it. */
export function shellOf(id: RollerModelId): Shell {
  let s = built.get(id);
  if (!s) built.set(id, (s = BUILD[id]()));
  return s;
}
export const isBall = (s: Shell): s is BallShell => 'clear' in s;
