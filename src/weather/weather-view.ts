import * as THREE from 'three';
import type { Vec3, VehicleState } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import type { Course } from '../track/layout.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { SpanBuilder } from '../track/span-mesh.ts';
import type { SpanMesh } from '../track/span-mesh.ts';
import { Avalanche } from './avalanche.ts';
import { eventClocks, gustAt } from './conditions.ts';
import type { WeatherConditions } from './conditions.ts';
import { buildGlaze } from './glaze.ts';
import { Lightning } from './lightning.ts';
import { buildPrecipitation } from './precipitation.ts';
import { addCaps, addClearedLane, addDrift } from './snow-cover.ts';
import { ploughedLaneTexture } from './textures.ts';
import { Timeline } from './timeline.ts';
import { TireTracks } from './tire-tracks.ts';
import { snowSparkle, wetFilm } from './wet.ts';

/** Everything the weather adds to a course's scenery. */
export interface WeatherView {
  readonly root: THREE.Group;
  readonly spans: readonly SpanMesh[];
  readonly lightning: Lightning | null;
  /** `vehicle` leaves tracks in the snow. */
  update(dtSeconds: number, distance: number, vehicle?: VehicleState): void;
  /** Back to how it was before the run. */
  reset(): void;
  readonly moments: TrackView['moments'] | null;
  dispose(): void;
}

export function buildWeather(course: Course, conditions: WeatherConditions | undefined, anisotropy: number): WeatherView | null {
  const { plan, spec } = course;
  if (!spec.weather) return null;
  const root = new THREE.Group();
  const spans: SpanMesh[] = [];
  const trash: { dispose(): void }[] = [];

  const white = sceneryMaterial({ name: 'snow', vertexColors: true }, snowSparkle(spec));
  trash.push(white);
  const snow = new SpanBuilder();
  for (const patch of plan.patches) if (patch.kind === 'drift') addDrift(snow, course, patch);
  if (spec.season === 'winter') addCaps(snow, course);
  if (!snow.isEmpty) spans.push(snow.build(white, { shadowRange: 90 }));

  if (plan.cleared) {
    const lane = new SpanBuilder();
    addClearedLane(lane, course);
    const map = ploughedLaneTexture(anisotropy, plan.cleared.halfWidth);
    const material = sceneryMaterial({ name: 'ploughed-lane', map, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, wetFilm(spec, 0.75));
    const span = lane.build(material);
    span.root.traverse((o) => (o.renderOrder = -1));
    spans.push(span);
    trash.push(map, material);
  }
  const glaze = buildGlaze(course);
  if (glaze) {
    spans.push(glaze.span);
    trash.push(glaze);
  }
  const falling = buildPrecipitation(course);
  if (falling) {
    root.add(falling.mesh);
    trash.push(falling);
  }
  const tracks = spec.season === 'winter' ? new TireTracks() : null;
  if (tracks) {
    root.add(tracks.mesh);
    trash.push(tracks);
  }
  const lightning = spec.weather.lightningEvery ? new Lightning(plan.seed, spec.weather.lightningEvery) : null;
  if (lightning) {
    root.add(lightning.mesh);
    trash.push(lightning);
  }
  const clocks = eventClocks(plan);
  const slides = clocks.map((clock) => new Avalanche(course, clock, white));
  for (const slide of slides) root.add(slide.root);
  trash.push(...slides);
  const timeline = new Timeline(clocks, conditions ?? null);

  const { wind: blowing, gust: gusting } = spec.weather;
  const wind: Vec3 = { x: 0, y: 0, z: 0 };
  let carS = 0;
  const show = (isLive: boolean): void => {
    for (const slide of slides) slide.show(carS);
    lightning?.show(timeline.elapsed, isLive);
  };
  return {
    root,
    spans,
    lightning,
    update(dt, distance, vehicle) {
      carS = distance;
      timeline.update(dt, distance);
      show(true);
      if (vehicle) tracks?.update(vehicle);
      glaze?.update(dt);
      wind.x = blowing + gusting * gustAt(timeline.elapsed);
      falling?.update(dt, distance, wind);
    },
    reset() {
      timeline.reset();
      tracks?.reset();
      show(false);
    },
    moments: clocks.length === 0 && !lightning ? null : {
      history: () => timeline.history(),
      seek(seconds, history) {
        timeline.seek(seconds, history);
        carS = timeline.distanceAt(seconds);
        show(false);
      },
    },
    dispose() {
      for (const item of trash) item.dispose();
      root.clear();
    },
  };
}
