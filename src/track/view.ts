import * as THREE from 'three';
import type { TrackLayout, Vec3 } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { Foliage } from './foliage.ts';
import { buildHazardMeshes } from './hazard-mesh.ts';
import type { CourseLayout } from './layout.ts';
import { buildLandmarks } from './landmarks.ts';
import { Props } from './props.ts';
import { buildWeather } from '../weather/weather-view.ts';
import { buildSignage } from './signage.ts';
import type { CourseSpec } from './course-spec.ts';
import { Sky, sunDirection } from './sky.ts';
import type { InstanceField, SpanMesh } from './span-mesh.ts';
import { buildTerrainMeshes } from './terrain-mesh.ts';
import { Woolly } from './woolly.ts';

/** Metres of course kept drawable behind and ahead of the car. */
const WINDOW_BACK_M = 90;
const WINDOW_AHEAD_M = 1900;
/** Re-cut the draw windows after this much travel. */
const WINDOW_STEP_M = 8;

/** Shadow box in light space: wide enough for the road, long enough for what's coming. */
const SHADOW = { halfWidth: 42, behind: 34, ahead: 104, mapWidth: 1024, mapHeight: 2048, distance: 130 } as const;

export function createTrackView(layout: TrackLayout, renderer: THREE.WebGLRenderer): TrackView {
  const { course, conditions } = layout as CourseLayout;
  if (!course) throw new Error('createTrackView needs a layout made by createTrackLayout');

  const root = new THREE.Group();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const { sea } = course.flank;
  const { spec } = course;
  const sky = new Sky(renderer, sea, spec.sky);
  const terrain = buildTerrainMeshes(course, anisotropy);
  const hazards = buildHazardMeshes(course, anisotropy);
  const signage = buildSignage(course, anisotropy);
  const landmarks = buildLandmarks(course, sea, terrain.rock);
  const foliage = new Foliage(course, terrain.trees);
  const props = new Props(layout.props, course.plan.props);
  const woolly = course.plan.props.some((p) => p.kind === 'sheep') ? new Woolly(layout.props, course) : null;
  const weather = buildWeather(course, conditions, anisotropy);
  const sun = new Sun(spec);

  const spans: SpanMesh[] = [...terrain.spans, ...hazards.spans, ...signage.spans, ...landmarks.spans, ...(weather?.spans ?? [])];
  const fields: InstanceField[] = hazards.fields;
  root.add(sky.root, terrain.flank.root, landmarks.group, foliage.root, props.root, sun.root);
  if (weather) root.add(weather.root);
  if (woolly) root.add(woolly.root);
  for (const span of spans) root.add(span.root);
  for (const field of fields) root.add(field.mesh);

  // Past where the fog closes there is nothing to draw.
  const sight = Math.min(WINDOW_AHEAD_M, spec.light.fogFar * 1.2 + 40);
  let windowAt = NaN;
  const setWindow = (distance: number): void => {
    windowAt = distance;
    const from = distance - WINDOW_BACK_M;
    const to = distance + sight;
    for (const span of spans) span.setWindow(from, distance, to);
    for (const field of fields) field.setWindow(from, to);
    foliage.setWindow(from, distance, to);
  };

  if (weather) {
    weather.onThunder = (distance) => view.onLightning?.(distance);
    weather.onSlide = (distance, kind) => view.onSlide?.(distance, kind);
  }
  const light = (): void => {
    const flash = weather?.flash ?? null;
    if (flash !== null) sun.flash(flash);
  };

  if (woolly) woolly.flock.onBaa = (at, who) => view.onBaa?.(at, who);

  const start = layout.spawn.position;
  setWindow(0);
  sun.follow(start, layout.frameAt(0).tangent);
  sky.update(0, start);

  const view: TrackView = {
    root,
    environment: sky.environment,
    fog: { color: spec.sky.haze, near: spec.light.fogNear, far: spec.light.fogFar },
    toSun: sunDirection(spec.sky),
    update(dtSeconds, focus, distanceMeters, vehicle) {
      if (!(Math.abs(distanceMeters - windowAt) < WINDOW_STEP_M)) setWindow(distanceMeters);
      sun.follow(focus, layout.frameAt(distanceMeters).tangent);
      sky.update(dtSeconds, focus);
      foliage.update(dtSeconds);
      landmarks.update(dtSeconds);
      weather?.update(dtSeconds, distanceMeters, vehicle);
      woolly?.update(weather?.elapsed ?? 0, focus);
      light();
    },
    syncProps(moved) {
      props.sync(moved);
      woolly?.sync(moved);
    },
    resetProps() {
      props.reset();
      woolly?.reset();
      weather?.reset();
      light();
    },
    ...(weather?.moments && {
      moments: {
        history: weather.moments.history,
        seek(seconds: number, history: readonly number[]) {
          weather.moments?.seek(seconds, history);
          light();
        },
      },
    }),
    dispose() {
      sky.dispose();
      terrain.dispose();
      hazards.dispose();
      signage.dispose();
      landmarks.dispose();
      foliage.dispose();
      props.dispose();
      woolly?.dispose();
      weather?.dispose();
      sun.dispose();
      for (const span of spans) span.dispose();
      for (const field of fields) field.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
  return view;
}

class Sun {
  readonly root = new THREE.Group();
  private readonly light: THREE.DirectionalLight;
  private readonly fill: THREE.HemisphereLight;
  private readonly direction: THREE.Vector3;
  private readonly fillPower: number;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly center = new THREE.Vector3();

  constructor({ sky, light: spec }: CourseSpec) {
    const light = (this.light = new THREE.DirectionalLight(spec.sun, spec.sunPower));
    this.fill = new THREE.HemisphereLight(spec.above, spec.below, spec.fillPower);
    this.fillPower = spec.fillPower;
    this.direction = sunDirection(sky);
    light.castShadow = true;
    light.shadow.mapSize.set(SHADOW.mapWidth, SHADOW.mapHeight);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.035;
    const camera = light.shadow.camera;
    camera.left = -SHADOW.halfWidth;
    camera.right = SHADOW.halfWidth;
    const halfLength = (SHADOW.behind + SHADOW.ahead) / 2;
    camera.bottom = -halfLength;
    camera.top = halfLength;
    camera.near = 1;
    camera.far = SHADOW.distance * 2;
    // Long axis of the map lies along the course, which never turns far from -Z.
    camera.up.set(0, 0, -1);
    camera.updateProjectionMatrix();
    this.right.crossVectors(camera.up, this.direction).normalize();
    this.up.crossVectors(this.direction, this.right).normalize();
    this.root.add(light, light.target, this.fill);
  }

  /** Centre the shadow box ahead of the car, moving only in whole texels so edges don't crawl. */
  follow(focus: Vec3, tangent: Vec3): void {
    const { center, light } = this;
    const lead = (SHADOW.ahead - SHADOW.behind) / 2;
    center.set(focus.x + tangent.x * lead, focus.y + tangent.y * lead, focus.z + tangent.z * lead);
    const texelX = (SHADOW.halfWidth * 2) / SHADOW.mapWidth;
    const texelY = (SHADOW.behind + SHADOW.ahead) / SHADOW.mapHeight;
    const x = center.dot(this.right);
    const y = center.dot(this.up);
    center.addScaledVector(this.right, Math.round(x / texelX) * texelX - x);
    center.addScaledVector(this.up, Math.round(y / texelY) * texelY - y);
    light.target.position.copy(center);
    light.position.copy(center).addScaledVector(this.direction, SHADOW.distance);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
  }

  /** Lightning lights from everywhere at once. */
  flash(amount: number): void {
    this.fill.intensity = this.fillPower + amount * 5;
  }

  dispose(): void {
    this.light.dispose();
    this.fill.dispose();
  }
}
