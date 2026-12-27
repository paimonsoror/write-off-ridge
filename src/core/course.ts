import type { PhysicsEngine, StageProgress, TrackLayout } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { createPhysics } from '../physics/index.ts';
import { StageJudge, createStageLayout, createStageView, stageCameras } from '../stages/index.ts';
import type { StageCamera, StageCourse } from '../stages/index.ts';
import { COURSES, courseById, createTrackLayout, createTrackView } from '../track/index.ts';
import type { CourseSpec } from '../track/index.ts';
import type { WebGLRenderer } from 'three';
import { RunJudge } from './run-judge.ts';

/** What a survival stage adds to a course. */
export interface StageRun {
  readonly layout: StageCourse;
  readonly judge: StageJudge;
  readonly cameras: readonly StageCamera[];
  readonly progress: StageProgress;
  /** When the car left the ramp and when it came down, on the run's clock; null until it has. */
  lipS: number | null;
  touchS: number | null;
}

/** A place to drive: the land, its physics, its scenery and whoever keeps score there. */
export interface Course {
  /** Null for the first downhill course, which is always there; otherwise the course or stage it is. */
  readonly id: string | null;
  /** Null at a jump. */
  readonly spec: CourseSpec | null;
  readonly track: TrackLayout;
  readonly physics: PhysicsEngine;
  readonly view: TrackView;
  readonly judge: RunJudge;
  /** Null on the downhill run. */
  readonly stage: StageRun | null;
}

type Step = (label: string, fraction: number) => Promise<void>;

/** The downhill run. Built once, in steps, behind the loading screen. */
export async function createHighway(renderer: WebGLRenderer, breathe: Step): Promise<Course> {
  await breathe('Surveying the mountain', 0.2);
  const spec = COURSES[0]!;
  const track = createTrackLayout();
  await breathe('Pouring the concrete', 0.3);
  const physics = await createPhysics(track);
  await breathe('Planting the palm trees', 0.4);
  return { id: null, spec, track, physics, view: createTrackView(track, renderer), judge: new RunJudge(track), stage: null };
}

/** Another way down, or a jump. Built when somebody goes there. */
export async function createDestination(id: string, renderer: WebGLRenderer): Promise<Course> {
  if (!COURSES.some((course) => course.id === id)) return createStage(id, renderer);
  const spec = courseById(id);
  const track = createTrackLayout(1, spec);
  const physics = await createPhysics(track);
  return { id, spec, track, physics, view: createTrackView(track, renderer), judge: new RunJudge(track), stage: null };
}

async function createStage(id: string, renderer: WebGLRenderer): Promise<Course> {
  const layout = createStageLayout(id);
  const physics = await createPhysics(layout);
  return {
    id,
    spec: null,
    track: layout,
    physics,
    view: createStageView(layout, renderer),
    judge: new RunJudge(layout),
    stage: {
      layout,
      judge: new StageJudge(layout),
      cameras: stageCameras(layout),
      progress: { phase: 'in_run', toLipMeters: layout.lipMeters, cleared: 0, jumpMeters: 0 },
      lipS: null,
      touchS: null,
    },
  };
}

export function resetCourse({ view, judge, stage }: Course): void {
  view.resetProps();
  judge.reset();
  if (!stage) return;
  stage.judge.reset();
  // The dashboard reads this before the first step of the new run.
  Object.assign(stage.progress, { phase: 'in_run', toLipMeters: stage.layout.lipMeters, cleared: 0, jumpMeters: 0 } satisfies StageProgress);
  stage.lipS = stage.touchS = null;
}

export function disposeCourse({ view, physics }: Course): void {
  view.dispose();
  physics.dispose();
}
