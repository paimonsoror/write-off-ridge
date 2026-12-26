import type { PhysicsEngine, StageProgress, TrackLayout } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { createPhysics } from '../physics/index.ts';
import { StageJudge, createStageLayout, createStageView, stageCameras } from '../stages/index.ts';
import type { StageCamera, StageCourse } from '../stages/index.ts';
import { createTrackLayout, createTrackView } from '../track/index.ts';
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
  const track = createTrackLayout();
  await breathe('Pouring the concrete', 0.3);
  const physics = await createPhysics(track);
  await breathe('Planting the palm trees', 0.4);
  return { track, physics, view: createTrackView(track, renderer), judge: new RunJudge(track), stage: null };
}

export async function createStage(id: string, renderer: WebGLRenderer): Promise<Course> {
  const layout = createStageLayout(id);
  const physics = await createPhysics(layout);
  return {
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
  stage.lipS = stage.touchS = null;
}

export function disposeCourse({ view, physics }: Course): void {
  view.dispose();
  physics.dispose();
}
