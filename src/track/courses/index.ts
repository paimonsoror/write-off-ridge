import type { CourseSpec } from '../course-spec.ts';
import { COAST } from './coast.ts';
import { COLD_SHOULDER } from './cold-shoulder.ts';

/** Every course a player can pick, in menu order. The first is the default. */
export const COURSES: readonly CourseSpec[] = [COAST, COLD_SHOULDER];

export function courseById(id: string): CourseSpec {
  const spec = COURSES.find((course) => course.id === id);
  if (!spec) throw new Error(`No course called ${id}`);
  return spec;
}
