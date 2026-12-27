import { GALE_FORCE } from '../src/track/courses/gale-force.ts';
import { MONSOON_GORGE } from '../src/track/courses/monsoon-gorge.ts';
import { PEA_SOUP_PASS } from '../src/track/courses/pea-soup-pass.ts';
import { RAINBOWS_END } from '../src/track/courses/rainbows-end.ts';
import type { CourseSpec } from '../src/track/index.ts';

/** Courses that are not finished, and so not in the menu yet. */
export const LOOKS: readonly CourseSpec[] = [RAINBOWS_END, MONSOON_GORGE, GALE_FORCE, PEA_SOUP_PASS];
