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
import { FloodClock } from './flood-clock.ts';
import { Flood } from './flood.ts';
import { buildGlaze } from './glaze.ts';
import { GustClock } from './gust-clock.ts';
import { GustView } from './gust-view.ts';
import { SlideClock } from './slide-clock.ts';
import { Lightning } from './lightning.ts';
import { buildPrecipitation } from './precipitation.ts';
import { buildRainbow } from './rainbow.ts';
import { addCaps, addClearedLane, addDrift } from './snow-cover.ts';
import { ploughedLaneTexture } from './textures.ts';
import { Storm } from './storm.ts';
import { StrikeClock } from './strike-clock.ts';
import { StrikeView } from './strike-view.ts';
import { Timeline } from './timeline.ts';
import { TireTracks } from './tire-tracks.ts';
import { snowSparkle, wetFilm } from './wet.ts';

/** Everything the weather adds to a course's scenery. */
export interface WeatherView {
  readonly root: THREE.Group;
  readonly spans: readonly SpanMesh[];
  /** Null where there is never any lightning. */
  readonly storm: Storm | null;
  /** Seconds since the run began, also in a replay. */
  readonly elapsed: number;
  onSlide?: TrackView['onSlide'];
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
    // The road under the solid part would be drawn for nothing: laid down first, it keeps the road from trying.
    const [middle, edges] = [new SpanBuilder(), new SpanBuilder()];
    addClearedLane(middle, edges, course);
    const map = ploughedLaneTexture(anisotropy, plan.cleared.halfWidth);
    trash.push(map);
    for (const [lane, isSolid] of [[middle, true], [edges, false]] as const) {
      const material = sceneryMaterial({ name: 'ploughed-lane', map, vertexColors: true, transparent: !isSolid, depthWrite: isSolid, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, wetFilm(spec, 0.75));
      const span = lane.build(material);
      span.root.traverse((o) => (o.renderOrder = -1));
      spans.push(span);
      trash.push(material);
    }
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
  if (spec.land.rainbow) {
    const rainbow = buildRainbow(course, spec.land.rainbow);
    root.add(rainbow);
    trash.push(rainbow.geometry, rainbow.material);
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
  const strikes = clocks.filter((clock) => clock instanceof StrikeClock);
  const events: { root: THREE.Group; show(carS: number, seconds: number): void; dispose(): void }[] = [];
  for (const clock of clocks) {
    if (clock instanceof SlideClock) events.push(new Avalanche(course, clock, white));
    else if (clock instanceof FloodClock) {
      const toys = sceneryMaterial({ name: 'prop', vertexColors: true });
      trash.push(toys);
      events.push(new Flood(course, clock, toys));
    }
  }
  const gusts = clocks.filter((clock) => clock instanceof GustClock);
  if (gusts.length > 0) events.push(new GustView(course, gusts));
  if (strikes.length > 0) events.push(new StrikeView(course, strikes));
  for (const event of events) root.add(event.root);
  trash.push(...events);
  const timeline = new Timeline(clocks, conditions ?? null);

  const { wind: blowing, gust: gusting } = spec.weather;
  const wind: Vec3 = { x: 0, y: 0, z: 0 };
  let carS = 0;
  const storm = lightning || strikes.length > 0 ? new Storm(lightning, strikes) : null;
  const show = (isLive: boolean): void => {
    for (const event of events) event.show(carS, timeline.elapsed);
    storm?.show(timeline.elapsed, isLive);
  };
  const view: WeatherView = {
    root,
    spans,
    storm,
    get elapsed() {
      return timeline.elapsed;
    },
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
    // Sheep remember when they were hit.
    moments: clocks.length === 0 && !lightning && !plan.props.some((p) => p.kind === 'sheep') ? null : {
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
  timeline.onStart = (clock) => {
    if (clock.kind === 'snow' || clock.kind === 'water') view.onSlide?.(clock.apart(carS), clock.kind);
  };
  return view;
}
