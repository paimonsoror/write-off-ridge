import * as THREE from 'three';
import type { Vec3 } from '../../shared/contract.ts';
import { SMOOTH, VERTEX } from '../ink-pass.ts';
import { changeInto } from '../wardrobe.ts';
import { clearIce, NIGHT_FRAGMENT, seaFragment, SKY_FRAGMENT, SPARK_FRAGMENT, SPARK_VERTEX } from './film-backdrop.ts';
import { filmShader, roleOf } from './film-materials.ts';
import type { Role } from './film-materials.ts';
import { FilmPass, edgesFor } from './film-pass.ts';
import type { Still } from './film-pass.ts';
import { createGrainMaps } from './grain-maps.ts';
import type { GrainMaps } from './grain-maps.ts';
import { moodFor } from './moods.ts';
import type { CloudSpec, FilmKind, Mood, Tint } from './moods.ts';
import type { FilmStyle } from '../styles.ts';
import { filmRoadTexture } from './road-map.ts';
import { SkyPainter } from './sky-painter.ts';
import { shapeUp, thinStrips } from './soft-shapes.ts';
import type { Softness } from './soft-shapes.ts';

const { smoothstep } = THREE.MathUtils;
const color = (): { value: THREE.Color } => ({ value: new THREE.Color() });
const tint = (into: { value: THREE.Color }, [hex, power]: Tint): void => void into.value.set(hex).multiplyScalar(power);

/** Particle kinds, as in the game's particle pool. */
const FLAME = 2;
const SPARK = 1;

/** A box this small holds nothing. */
const NO_CAR = -1e3;
/** Half the moon's width over its distance. Films like it large. */
const MOON_SIZE = 0.088;

const FLANK: Softness = { color: true };
const FAR_BUSH: Softness = { rounds: 0 };
const BUSH: Softness = { rounds: 1 };

/** Move a point along an axis to the nearest whole step. */
function snap(point: THREE.Vector3, axis: THREE.Vector3, step: number): void {
  const along = point.dot(axis);
  point.addScaledVector(axis, Math.round(along / step) * step - along);
}

/** A look lit like an animated film. It moves the sun, repaints the sky and re-dresses materials, and touches nothing it cannot put back. */
export class FilmLook {
  private kind: FilmKind | null = null;
  private place = -1;
  private mood: Mood | null = null;
  private readonly maps: GrainMaps;
  private readonly road: THREE.Texture;
  private readonly painter: SkyPainter;
  private readonly pass: FilmPass;
  private readonly u = {
    uSkyMap: { value: null as THREE.Texture | null },
    uGrain: { value: null as THREE.Texture | null },
    uRock: { value: null as THREE.Texture | null },
    uLeaf: { value: null as THREE.Texture | null },
    uFilmRoad: { value: null as THREE.Texture | null },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: color(),
    uHazeSun: color(), uHazeAway: color(), uHaze: { value: new THREE.Vector2() },
    uFillAbove: color(), uFillSun: color(), uFillAway: color(), uFillGround: color(), uFillCliff: color(),
    uFloor: color(), uStone: { value: 1 }, uGlare: { value: 1 }, uDisc: { value: 1 }, uMoon: { value: 0 },
    uSeaDeep: color(), uSeaShallow: color(), uGlitter: { value: 1 },
    uCloudMap: { value: null as THREE.Texture | null }, uAdrift: { value: new THREE.Vector2() },
    uShadowStep: { value: 0 }, uPixels: { value: 1 },
    uCar: { value: new THREE.Matrix4() }, uCarMid: { value: new THREE.Vector3() }, uCarHalf: { value: new THREE.Vector3().setScalar(NO_CAR) },
    uBlaze: { value: new THREE.Vector4(0, -1e4, 0, 1) }, uBlazeColor: color(),
  };
  private readonly sky = {
    uZenith: color(), uMiddle: color(), uLow: color(), uGlow: color(), uCloudLit: color(), uCloudShade: color(), uLand: color(), uLandLit: color(),
    uShown: { value: new THREE.Vector3() },
  };
  private readonly roles = new WeakMap<THREE.Material, Role>();
  private readonly closed = new WeakSet<THREE.BufferGeometry>();
  private readonly pools: THREE.Mesh[] = [];
  private sun: THREE.DirectionalLight | null = null;
  private subject: THREE.Object3D | null = null;
  /** The course's own clouds. Hidden, but they know how far the wind has taken them. */
  private clouds: THREE.Mesh | null = null;
  private measured: THREE.Object3D | null = null;
  private hasCliff = false;
  private hasMoon = false;
  private readonly wasAt = new THREE.Vector3();
  private stillFor = 0;
  /** Metres per second, evened out. */
  private pace = 0;
  private lastAt = 0;
  private canFocus = true;
  /** Whether standing still makes a portrait. */
  canPose = true;
  /** Who the portrait is of, if not the vehicle. */
  sitter: Vec3 | null = null;
  /** Set by whoever wants single pictures instead of a game. Changing its mood takes another `setSun` to show. */
  still: Still | null = null;
  private readonly toSun = new THREE.Vector3(0.52, 0.72, 0.46).normalize();
  /** The course's light from everywhere. It jumps when lightning strikes. */
  private around: THREE.HemisphereLight | null = null;
  /** How strong the course's own light is while no lightning adds to it. */
  private calmFill = 0;
  private calmSun = 0;
  /** Colours the course gave its own sky. */
  private skyColors: Record<string, THREE.IUniform> | null = null;
  private height = 1;
  private fireLevel = 0;
  private readonly fireAt = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly keptPosition = new THREE.Vector3();
  private readonly keptColor = new THREE.Color();
  private readonly sunLight = new THREE.Color();

  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const anisotropy = Math.min(2, renderer.capabilities.getMaxAnisotropy());
    this.maps = createGrainMaps(anisotropy);
    this.road = filmRoadTexture(Math.min(6, renderer.capabilities.getMaxAnisotropy()));
    this.u.uGrain.value = this.maps.grain;
    this.u.uRock.value = this.maps.rock;
    this.u.uLeaf.value = this.maps.leaf;
    this.u.uFilmRoad.value = this.road;
    this.painter = new SkyPainter({ ...this.sky, uSunDir: this.u.uSunDir, uHazeSun: this.u.uHazeSun, uHazeAway: this.u.uHazeAway, uHaze: this.u.uHaze });
    this.u.uSkyMap.value = this.painter.target.texture;
    this.pass = new FilmPass(this.u, new THREE.ShaderMaterial({
      name: 'film-smooth',
      vertexShader: VERTEX,
      fragmentShader: SMOOTH,
      uniforms: { tInked: { value: null }, uTexel: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
  }

  /** Until then the ground has no grain. */
  get ready(): Promise<void> {
    return this.maps.ready;
  }

  setKind(kind: FilmKind, { edges = 0, contact = true, glow = true, focus = true }: NonNullable<FilmStyle['spare']> = {}): void {
    this.pass.setExtras(edgesFor(this.renderer, edges), contact, glow);
    this.canFocus = focus;
    // The shaders are the same whatever is left out, so a change in the middle of a run costs nothing.
    if (kind === this.kind) return;
    this.place = -1;
    this.kind = kind;
    // Building shaders takes the graphics driver seconds. It has threads of its own for that, as long as it hears early.
    this.pass.compile(this.renderer);
    this.painter.compile(this.renderer, kind === 'tabletop' ? 'craft' : 'film');
  }

  /** Where this place's own sun stands. */
  setSun(toSun: THREE.Vector3): void {
    this.toSun.copy(toSun);
    this.place = -1;
  }

  setSize(width: number, height: number): void {
    this.height = height;
    this.pass.setSize(width, height);
  }

  /** Paint the sky and set the light for wherever the scene is. */
  private goTo(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const place = scene.fog instanceof THREE.Fog ? scene.fog.color.getHex() : 0;
    if (place === this.place) return;
    this.place = place;
    const { sun, skyColors, around } = this;
    const own = moodFor(this.kind!, place, () => ({
      toSun: this.toSun,
      sunColor: sun?.color ?? new THREE.Color(0xfff3df),
      sunPower: sun?.intensity ?? 3.9,
      above: around?.color ?? new THREE.Color(0xdcebfb),
      below: around?.groundColor ?? new THREE.Color(0xc7a578),
      fillPower: around?.intensity ?? 1.7,
      zenith: (skyColors?.['zenith']?.value as THREE.Color | undefined) ?? new THREE.Color(0x2f7fd8),
      middle: (skyColors?.['middle']?.value as THREE.Color | undefined) ?? new THREE.Color(0x9ccbee),
      haze: new THREE.Color(place),
      clouds: this.clouds?.userData['look'] as CloudSpec | undefined,
      sight: scene.fog instanceof THREE.Fog ? scene.fog.far : 2300,
      hasMoon: this.hasMoon,
    }));
    const mood = (this.mood = this.still ? this.still.mood(own) : own);
    const { u, sky } = this;
    u.uSunDir.value.set(...mood.sun).normalize();
    tint(u.uSunColor, mood.sunlight);
    tint(u.uHazeSun, mood.haze.toSun);
    tint(u.uHazeAway, mood.haze.away);
    u.uHaze.value.set(mood.haze.density, 1 / mood.haze.thins);
    tint(u.uFillAbove, mood.fill.above);
    tint(u.uFillSun, mood.fill.sunward);
    tint(u.uFillAway, mood.fill.away);
    tint(u.uFillGround, mood.fill.ground);
    tint(u.uFloor, mood.floor);
    u.uStone.value = mood.stone ?? 1;
    u.uDisc.value = mood.disc ?? 1;
    u.uMoon.value = this.hasMoon ? MOON_SIZE : 0;
    u.uGlare.value = 0.4 / mood.exposure;
    u.uSeaDeep.value.set(mood.sea.deep);
    u.uSeaShallow.value.set(mood.sea.shallow);
    u.uGlitter.value = mood.sea.glitter;
    tint(sky.uZenith, mood.sky.zenith);
    tint(sky.uMiddle, mood.sky.middle);
    tint(sky.uLow, mood.sky.low);
    tint(sky.uGlow, mood.sky.glow);
    tint(sky.uCloudLit, mood.sky.cloudLit);
    tint(sky.uCloudShade, mood.sky.cloudShade);
    tint(sky.uLand, mood.sky.land);
    tint(sky.uLandLit, mood.sky.landLit);
    sky.uShown.value.set(mood.clouds, mood.cirrus, mood.hills);
    this.painter.paint(renderer, this.kind === 'tabletop', mood.isStormy ?? false);
    u.uCloudMap.value = this.painter.clouds?.texture ?? null;
    this.pass.setMood(mood, this.kind!);
  }

  adopt(root: THREE.Object3D): void {
    root.traverse(this.meet);
  }

  /**
   * Adopt something that `renderer.compile` is about to build shaders for. They come out different for the screen and for a
   * picture like the one this look draws into, so that picture is left as the target. Drawing sets its own.
   */
  prepare(root: THREE.Object3D): void {
    this.adopt(root);
    this.renderer.setRenderTarget(this.pass.canvas);
  }

  /** Kept, because it is handed out every frame. */
  private readonly meet = (object: THREE.Object3D): void => {
    if (object instanceof THREE.DirectionalLight) this.sun ??= object;
    else if (object instanceof THREE.HemisphereLight) this.around ??= object;
    if (!(object instanceof THREE.Mesh)) return;
    const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
    if (Array.isArray(material)) for (const m of material) this.dress(m, object);
    else this.dress(material, object);
  };

  private dress(material: THREE.Material, mesh: THREE.Mesh): void {
    const isNew = changeInto(material, this.kind!);
    if (material instanceof THREE.ShaderMaterial) {
      if (isNew) this.dressCustom(material, mesh);
      if (mesh.name === 'clouds') {
        this.clouds = mesh;
        if (isNew && this.kind === 'film' && ((mesh.userData['look'] as CloudSpec | undefined)?.low ?? 0) > 0) this.painter.compile(this.renderer, 'storm');
      }
      if ('tLetters' in material.uniforms && mesh.visible && !material.transparent) this.pass.headline = material.uniforms['uDepth'] as { value: number };
      if (material.name === 'night-sky') this.hasMoon = true;
      if ('uAtlas' in material.uniforms && 'uNear' in material.uniforms) {
        if (mesh.layers.isEnabled(0)) this.pools.push(mesh);
      } else if ('zenith' in material.uniforms && 'ground' in material.uniforms) this.skyColors = material.uniforms;
      return;
    }
    let role = this.roles.get(material);
    if (!role) {
      role = roleOf(material, mesh);
      this.roles.set(material, role);
    }
    if (role === 'flank') {
      this.hasCliff = true;
      shapeUp(mesh.geometry, true, FLANK);
    } else if (role === 'bush') {
      // Far bushes are specks: sharing corners is all they need.
      const isFar = !mesh.receiveShadow && mesh.geometry.getAttribute('position').count < 180;
      shapeUp(mesh.geometry, true, isFar ? FAR_BUSH : BUSH);
    }
    if (role === 'body') this.closeGaps(mesh.geometry);
    if (!isNew) return;
    if (role === 'body' && mesh.renderOrder === 0) mesh.renderOrder = -0.5;
    const before = material.onBeforeCompile;
    const ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : () => before.toString();
    const { kind, u } = this;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      filmShader(shader, role, u, kind!);
    };
    material.customProgramCacheKey = () => `${kind}-${role}|${ownKey.call(material)}`;
    material.needsUpdate = true;
  }

  /** Find the gaps between panels, once for each shape, and what is next to them. */
  private closeGaps(geometry: THREE.BufferGeometry): void {
    if (this.closed.has(geometry)) return;
    this.closed.add(geometry);
    const strips = thinStrips(geometry);
    if (!strips) return;
    geometry.setAttribute('aBeside', strips.beside);
    geometry.setAttribute('aFacing', strips.facing);
  }

  /** The game's hand-written shaders, recognised by the uniforms they read. */
  private dressCustom(material: THREE.ShaderMaterial, { renderOrder }: THREE.Mesh): void {
    const has = (...names: string[]): boolean => names.every((name) => name in material.uniforms);
    Object.assign(material.uniforms, this.u);
    if (has('zenith', 'middle', 'haze', 'ground')) material.fragmentShader = SKY_FRAGMENT;
    else if (has('deep', 'shallow', 'time')) material.fragmentShader = seaFragment(this.kind === 'tabletop');
    else if (has('uAtlas', 'uNear')) Object.assign(material, { vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT });
    else if (has('ice', 'frost', 'mirrorHaze')) material.fragmentShader = clearIce(material.fragmentShader);
    else if (material.name === 'night-sky') material.fragmentShader = NIGHT_FRAGMENT;
    // Headlands (12) and clouds (13) are in the painted sky already. Lightning stays exactly as the game times it: how it rises and falls is a safety matter.
    else if ('USE_TINT' in material.defines) material.visible = renderOrder !== 12 && renderOrder !== 13;
    // Neon signs are the stars of the night they hang in: a wide halo in the air, and a strong pool on the road and the cliff.
    else if (material.name === 'glow') material.fragmentShader = material.fragmentShader.replace(/}\s*$/, `  gl_FragColor.rgb *= ${has('rim') ? '3.0' : '2.4'};\n}`);
    // Finished screen colours, brought back to light.
    else if (!material.fragmentShader.includes('colorspace_fragment')) material.fragmentShader = material.fragmentShader.replace(/}\s*$/, '  gl_FragColor.rgb = pow(gl_FragColor.rgb, vec3(2.2)) * 1.15;\n}');
    material.needsUpdate = true;
  }

  /** The light, whoever burns, and what the camera should be looking at. */
  private survey(scene: THREE.Scene): void {
    this.pools.length = 0;
    this.hasCliff = this.hasMoon = false;
    this.sun = this.around = this.subject = this.clouds = this.pass.headline = null;
    this.adopt(scene);
    for (const o of scene.children) if ((o.name.startsWith('car-') || o.name.startsWith('ride-')) && !o.name.includes('effects')) this.subject = o;
  }

  /** Tell the ground where the vehicle is. Its box is measured once, when it is new. */
  private standCar(): void {
    const { subject } = this;
    const { uCar, uCarMid, uCarHalf } = this.u;
    if (!subject) {
      this.measured = null;
      uCarHalf.value.setScalar(NO_CAR);
      return;
    }
    subject.updateWorldMatrix(true, false);
    uCar.value.copy(subject.matrixWorld).invert();
    if (subject === this.measured) return;
    this.measured = subject;
    subject.updateWorldMatrix(false, true);
    const box = new THREE.Box3();
    const part = new THREE.Box3();
    const toCar = new THREE.Matrix4();
    subject.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const geometry = o.geometry as THREE.BufferGeometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.union(part.copy(geometry.boundingBox!).applyMatrix4(toCar.multiplyMatrices(uCar.value, o.matrixWorld)));
    });
    if (box.isEmpty()) return;
    box.getCenter(uCarMid.value);
    box.getSize(uCarHalf.value).multiplyScalar(0.5);
    // Mirrors, plough blades and elbows hang over the side, but they shade next to nothing.
    uCarHalf.value.x = Math.max(0.2, uCarHalf.value.x - 0.08);
  }

  private swaySun({ x, y }: THREE.Vector2): void {
    const { value } = this.u.uSunDir;
    value.set(...this.mood!.sun).normalize();
    this.right.set(value.z, 0, -value.x).normalize();
    this.up.crossVectors(value, this.right);
    value.addScaledVector(this.right, x).addScaledVector(this.up, y).normalize();
  }

  /** Aim the game's sun where this look wants it. Whole texels only, so that shadow edges don't crawl. */
  private aimSun(light: THREE.DirectionalLight): void {
    const { shadow, target, position } = light;
    const { uSunDir } = this.u;
    this.keptPosition.copy(position);
    this.keptColor.copy(light.color).multiplyScalar(light.intensity);
    const distance = position.distanceTo(target.position);
    const { camera, mapSize } = shadow;
    this.u.uShadowStep.value = (camera.right - camera.left) / mapSize.x / (camera.far - camera.near);
    this.right.crossVectors(camera.up, uSunDir.value).normalize();
    this.up.crossVectors(uSunDir.value, this.right).normalize();
    const v = this.v.copy(target.position);
    snap(v, this.right, (camera.right - camera.left) / mapSize.x);
    snap(v, this.up, (camera.top - camera.bottom) / mapSize.y);
    position.copy(v).addScaledVector(uSunDir.value, distance);
    light.updateMatrixWorld();
    // Lightning close by is the game's own light turned up, and goes down again with it.
    const struck = this.calmSun > 0 ? Math.min(4, light.intensity / this.calmSun) : 1;
    this.sunLight.copy(this.u.uSunColor.value).multiplyScalar(struck / light.intensity);
    light.color.copy(this.sunLight);
  }

  /** One soft light in the middle of all the flames, as bright as there are many. */
  private tendFire(camera: THREE.PerspectiveCamera): void {
    this.pass.smokeMaterial.uniforms['uTime']!.value = (this.still?.seconds ?? performance.now() / 1000) % 600;
    let total = 0;
    this.v.set(0, 0, 0);
    for (const { geometry, visible } of this.pools) {
      if (!visible) continue;
      const g = geometry as THREE.InstancedBufferGeometry;
      const place = g.getAttribute('iPlace').array;
      const shade = g.getAttribute('iTint').array;
      const kind = g.getAttribute('iKind').array;
      for (let i = 0; i < g.instanceCount; i++) {
        const k = kind[i] === FLAME ? place[i * 4 + 3]! * shade[i * 4 + 3]! : kind[i] === SPARK ? shade[i * 4 + 3]! * 0.035 : 0;
        if (k === 0) continue;
        total += k;
        this.v.x += place[i * 4]! * k;
        this.v.y += place[i * 4 + 1]! * k;
        this.v.z += place[i * 4 + 2]! * k;
      }
    }
    if (total > 0) this.fireAt.copy(this.v).multiplyScalar(1 / total);
    this.fireLevel += (Math.min(1.6, total * 0.8) - this.fireLevel) * (this.still ? 1 : 0.3);
    if (this.fireLevel < 0.004) this.fireLevel = 0;
    const { uBlaze, uBlazeColor } = this.u;
    uBlaze.value.set(this.fireAt.x, this.fireAt.y + 0.25, this.fireAt.z, 0.14);
    uBlazeColor.value.setRGB(1, 0.4, 0.09).multiplyScalar(26 * this.fireLevel);
    const s = this.pass.smokeMaterial.uniforms;
    (s['uBlazeView']!.value as THREE.Vector4).copy(uBlaze.value).setW(1).applyMatrix4(camera.matrixWorldInverse).setW(0.14);
    (s['uSunView']!.value as THREE.Vector3).copy(this.u.uSunDir.value).transformDirection(camera.matrixWorldInverse);
    (s['uUpView']!.value as THREE.Vector3).set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
  }

  /** A parked car is a portrait: what is behind it goes soft. On the move everything has to be sharp. */
  private focus(camera: THREE.PerspectiveCamera): void {
    const { subject, pass } = this;
    if (this.still || !subject) {
      pass.touch = 1;
      pass.focusing = 0;
      pass.isQuick = false;
      pass.isStill = this.still !== null;
      return;
    }
    const at = this.sitter ?? subject.position;
    const moved = this.wasAt.distanceTo(at);
    const now = performance.now();
    const seconds = (now - this.lastAt) / 1000;
    this.lastAt = now;
    if (seconds > 0.001) this.pace += (Math.min(80, moved / seconds) - this.pace) * Math.min(1, seconds * 4);
    // At speed nobody sees where a post meets the grass, and every millisecond counts. Crashes are slow enough to get it back.
    pass.touch = 1 - smoothstep(this.pace, 5, 11);
    this.wasAt.copy(at);
    this.stillFor = moved < 0.012 && this.canPose ? Math.min(40, this.stillFor + 1) : 0;
    const distance = this.v.setFromMatrixPosition(camera.matrixWorld).distanceTo(at);
    const isMoving = this.stillFor < 4;
    if (this.kind === 'tabletop' && isMoving) {
      // A model photographed from close by: soft at both ends, sharp for as far as anybody needs to steer.
      pass.focus.set(Math.min(3.5, distance * 0.6), 95, 260, 0.4);
      pass.isQuick = true;
      pass.isStill = false;
      pass.focusing = distance < 1.7 || !this.canFocus ? 0 : 1;
      return;
    }
    pass.isQuick = false;
    const isRide = subject.name.startsWith('ride-');
    const depth = isRide ? 1.1 : 2.9;
    pass.focus.set(Math.max(0.4, distance - depth), distance + depth, isRide ? 9 : 16, 0.8);
    pass.isStill = this.stillFor > 6;
    pass.focusing = distance < 1.7 || !this.canFocus ? 0 : smoothstep(this.stillFor, 4, 30);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.survey(scene);
    if (!((this.around?.userData['flash'] as number | undefined) ?? 0)) {
      this.calmFill = this.around?.intensity ?? 0;
      this.calmSun = this.sun?.intensity ?? 0;
    }
    this.goTo(renderer, scene);
    if (this.hasCliff) tint(this.u.uFillCliff, this.mood!.fill.cliff);
    else this.u.uFillCliff.value.setScalar(0);
    camera.updateMatrixWorld();
    this.tendFire(camera);
    this.u.uAdrift.value.set((this.clouds?.rotation.y ?? 0) / (2 * Math.PI), this.painter.clouds ? 1 : 0);
    this.standCar();
    this.focus(camera);
    // Lightning lights the air as well as the ground: the whole picture jumps.
    // It follows the course's own flash and adds nothing of its own: one rise, one fall, softer for whoever asked for less motion.
    this.pass.flash = this.calmFill > 0 ? THREE.MathUtils.clamp((this.around?.intensity ?? 0) / this.calmFill - 1, 0, 3) : 0;
    this.u.uPixels.value = (camera.projectionMatrix.elements[5]! * this.height) / 2;
    const light = this.sun;
    this.pass.still = this.still;
    if (this.still) this.swaySun(this.still.sway);
    if (light) this.aimSun(light);
    this.pass.showSmoke(this.pools);
    this.pass.render(renderer, scene, camera);
    if (!light) return;
    light.position.copy(this.keptPosition);
    light.color.copy(this.keptColor).multiplyScalar(1 / light.intensity);
    light.updateMatrixWorld();
  }

  dispose(): void {
    this.pass.dispose();
    this.painter.dispose();
    this.maps.dispose();
    this.road.dispose();
  }
}
