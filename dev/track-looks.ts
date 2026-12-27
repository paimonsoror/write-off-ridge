import { GALE_FORCE } from '../src/track/courses/gale-force.ts';
import { MONSOON_GORGE } from '../src/track/courses/monsoon-gorge.ts';
import { RAINBOWS_END } from '../src/track/courses/rainbows-end.ts';
import type { CourseSpec } from '../src/track/index.ts';

/** Only to look at `LandSpec.open`, until there is a real bridge. */
const BRIDGE_TRIAL: CourseSpec = { ...RAINBOWS_END, id: 'bridge_trial', land: { ...RAINBOWS_END.land, open: [[330, 1500]], arches: [], falls: [], stacks: 0 } };

/** Courses that are not finished, and so not in the menu yet. */
export const LOOKS: readonly CourseSpec[] = [RAINBOWS_END, MONSOON_GORGE, BRIDGE_TRIAL, GALE_FORCE];
