import * as THREE from 'three';
import type { DynamicPropSpec, PropState, StageLayout, Vec3 } from '../shared/contract.ts';
import type { TrackView } from '../shared/view-contract.ts';
import { sceneryMaterial } from '../track/materials.ts';
import { HAZE_COLOR, SUN_DIRECTION, Sky } from '../track/sky.ts';
import { rgb } from '../track/span-mesh.ts';
import { asphaltTexture } from '../track/textures.ts';
import { atlasTexture, liveryShift, numberCell, numberShift, paintTexture } from './atlas.ts';
import { buildDressing, paintJob } from './dressing.ts';
import { Water, buildGround } from './ground-mesh.ts';
import type { StageCourse } from './layout.ts';
import { ModelBuilder } from './model-builder.ts';
import type { StagePlan } from './plan-types.ts';
import { drawBoat, drawBus, drawCabinet, drawCar, drawCaravan, drawContainer } from './prop-models.ts';
import type { PropKind } from './prop-shapes.ts';
import { buildStructure } from './structure.ts';

/** Shadow box in light space: the width of the landing, and well ahead of a car in the air. */
const SHADOW = { halfWidth: 44, behind: 40, ahead: 108, mapWidth: 1024, mapHeight: 2048, distance: 170 } as const;

/** One stage, drawn. Takes only layouts from createStageLayout. */
export function createStageView(layout: StageLayout, renderer: THREE.WebGLRenderer): TrackView {
  const stage = layout as StageCourse;
  if (!stage.plan) throw new Error('createStageView needs a layout made by createStageLayout');
  const { plan, sheet } = stage;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const root = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };

  const sky = own(new Sky(renderer, plan.seaLevel));
  const water = own(new Water(plan.seaLevel, plan.lip.s + 200));
  const ground = own(buildGround(plan, sheet, anisotropy));
  const atlas = own(atlasTexture(stage.stage, plan.setting, anisotropy));
  const canvas = { solid: new ModelBuilder(), road: new ModelBuilder(), paint: new ModelBuilder() };
  buildStructure(canvas, stage);
  const dressing = own(buildDressing(canvas.solid, stage, atlas));
  const props = own(new Props(layout.props, plan, atlas));
  const sun = own(new Sun());

  const add = (name: string, builder: ModelBuilder, material: THREE.Material, casts: boolean): void => {
    const mesh = new THREE.Mesh(own(builder.build()), own(material));
    mesh.name = name;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
  };
  add('structure', canvas.solid, sceneryMaterial({ map: atlas, vertexColors: true }), true);
  add('deck', canvas.road, sceneryMaterial({ map: own(asphaltTexture(anisotropy)), vertexColors: true }), true);
  add('paint', canvas.paint, sceneryMaterial({
    map: own(paintTexture(anisotropy)), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }), false);
  root.add(sky.root, water.mesh, ground.root, dressing.root, props.root, sun.root);

  const start = layout.spawn.position;
  sun.follow(start);
  sky.update(0, start);
  return {
    root,
    get environment() {
      return sky.environment;
    },
    fog: { color: HAZE_COLOR, near: 160, far: 2300 },
    update(dtSeconds, focus, distanceMeters) {
      sun.follow(focus);
      sky.update(dtSeconds, focus);
      water.update(dtSeconds);
      const past = distanceMeters - layout.lipMeters;
      dressing.update(dtSeconds, past > 0 ? 1 : past > -70 ? 0.55 : 0.12);
    },
    syncProps: (moved) => props.sync(moved),
    resetProps: () => props.reset(),
    dispose() {
      for (const thing of owned) thing.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}

export class Sun {
  readonly root = new THREE.Group();
  private readonly light = new THREE.DirectionalLight(0xfff3df, 3.9);
  private readonly fill = new THREE.HemisphereLight(0xdcebfb, 0xc7a578, 1.7);
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly center = new THREE.Vector3();

  constructor() {
    const { light } = this;
    light.castShadow = true;
    light.shadow.mapSize.set(SHADOW.mapWidth, SHADOW.mapHeight);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.04;
    const camera = light.shadow.camera;
    camera.left = -SHADOW.halfWidth;
    camera.right = SHADOW.halfWidth;
    const halfLength = (SHADOW.behind + SHADOW.ahead) / 2;
    camera.bottom = -halfLength;
    camera.top = halfLength;
    camera.near = 1;
    camera.far = SHADOW.distance * 2;
    camera.up.set(0, 0, -1);
    camera.updateProjectionMatrix();
    this.right.crossVectors(camera.up, SUN_DIRECTION).normalize();
    this.up.crossVectors(SUN_DIRECTION, this.right).normalize();
    this.root.add(light, light.target, this.fill);
  }

  /** Centre the shadow box ahead of the car, in whole texels so edges don't crawl. */
  follow(focus: Vec3): void {
    const { center, light } = this;
    center.set(focus.x, focus.y, focus.z - (SHADOW.ahead - SHADOW.behind) / 2);
    const texelX = (SHADOW.halfWidth * 2) / SHADOW.mapWidth;
    const texelY = (SHADOW.behind + SHADOW.ahead) / SHADOW.mapHeight;
    const x = center.dot(this.right);
    const y = center.dot(this.up);
    center.addScaledVector(this.right, Math.round(x / texelX) * texelX - x);
    center.addScaledVector(this.up, Math.round(y / texelY) * texelY - y);
    light.target.position.copy(center);
    light.position.copy(center).addScaledVector(SUN_DIRECTION, SHADOW.distance);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
  }

  dispose(): void {
    this.light.dispose();
    this.fill.dispose();
  }
}

const MODELS: Partial<Record<PropKind, (b: ModelBuilder) => void>> = {
  car: drawCar, container: drawContainer, bus: drawBus, caravan: drawCaravan, boat: drawBoat, cabinet: drawCabinet,
};
const LIVERIED: Partial<Record<PropKind, 'container' | 'bus' | 'caravan'>> = { container: 'container', bus: 'bus', caravan: 'caravan' };

/** The targets that move: one instanced mesh per kind, each with its own livery, colour and number. */
class Props {
  readonly root = new THREE.Group();
  private readonly specs: readonly DynamicPropSpec[];
  private readonly slots = new Map<number, { mesh: THREE.InstancedMesh; index: number }>();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly material: THREE.Material;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly unit = new THREE.Vector3(1, 1, 1);

  constructor(specs: readonly DynamicPropSpec[], plan: StagePlan, atlas: THREE.Texture) {
    this.specs = specs;
    const [u0, v0, u1, v1] = numberCell(1);
    this.material = sceneryMaterial({ map: atlas, vertexColors: true }, (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute vec4 aShift;\nattribute vec4 aTint;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          const vec2 PLATE = vec2(${((u0 + u1) / 2).toFixed(6)}, ${((v0 + v1) / 2).toFixed(6)});
          if (aPart > 0.5 && aPart < 1.5) vMapUv += aShift.xy;
          else if (aPart > 1.5 && aPart < 2.5) vMapUv = PLATE + (vMapUv - PLATE) * aTint.w + aShift.zw;`)
        .replace('#include <color_vertex>', '#include <color_vertex>\nif (aPart > 2.5) vColor.rgb *= aTint.rgb;');
    });
    for (const kind of new Set(plan.props.map((prop) => prop.kind))) {
      const draw = MODELS[kind];
      if (!draw) continue;
      const builder = new ModelBuilder();
      draw(builder);
      const geometry = builder.build(true);
      const members = specs.filter((spec) => spec.kind === kind);
      const shifts = new Float32Array(members.length * 4);
      const tints = new Float32Array(members.length * 4);
      members.forEach((spec, i) => {
        const livery = LIVERIED[kind];
        const target = Math.floor((spec.id * plan.targets.length) / specs.length) + 1;
        const yaw = plan.props[spec.id]!.yaw;
        shifts.set([...(livery ? liveryShift(livery, spec.id * 5 + Math.floor(spec.id / 6)) : [0, 0]), ...numberShift(target)], i * 4);
        // Numbers read the right way up for the car coming at them, whichever way the prop is parked.
        tints.set([...rgb(paintJob(spec.id)), Math.abs(yaw) > 0.8 && yaw > 0 ? -1 : 1], i * 4);
      });
      geometry.setAttribute('aShift', new THREE.InstancedBufferAttribute(shifts, 4));
      geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 4));
      const mesh = new THREE.InstancedMesh(geometry, this.material, members.length);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = kind;
      members.forEach((spec, index) => this.slots.set(spec.id, { mesh, index }));
      this.meshes.push(mesh);
      this.root.add(mesh);
    }
    this.reset();
  }

  sync(moved: readonly PropState[]): void {
    for (const state of moved) {
      const slot = this.slots.get(state.id);
      if (!slot) continue;
      this.matrix.compose(this.position.copy(state.position), this.rotation.copy(state.rotation), this.unit);
      slot.mesh.setMatrixAt(slot.index, this.matrix);
      slot.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  reset(): void {
    this.sync(this.specs);
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
