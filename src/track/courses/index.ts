import type { CourseSpec } from '../course-spec.ts';
import { COAST } from './coast.ts';
import { COLD_SHOULDER } from './cold-shoulder.ts';
import { GALE_FORCE } from './gale-force.ts';
import { LIGHTNING_ALLEY } from './lightning-alley.ts';
import { MONSOON_GORGE } from './monsoon-gorge.ts';
import { PEA_SOUP_PASS } from './pea-soup-pass.ts';
import { RAINBOWS_END } from './rainbows-end.ts';

/** Every course a player can pick, in menu order. The first is the default. */
export const COURSES: readonly CourseSpec[] = [COAST, RAINBOWS_END, COLD_SHOULDER, MONSOON_GORGE, PEA_SOUP_PASS, GALE_FORCE, LIGHTNING_ALLEY];

export function courseById(id: string): CourseSpec {
  const spec = COURSES.find((course) => course.id === id);
  if (!spec) throw new Error(`No course called ${id}`);
  return spec;
}
