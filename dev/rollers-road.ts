import * as THREE from 'three';
import { CameraRig } from '../src/core/camera-rig.ts';
import { createRenderer } from '../src/core/renderer.ts';
import { RunJudge } from '../src/core/run-judge.ts';
import { Subject } from '../src/core/subject.ts';
import { createLook } from '../src/look/index.ts';
import { createRollerAutopilot } from '../src/physics/rollers/autopilot.ts';
import { createRollerPhysics, ROLLER_STOCK } from '../src/physics/rollers/index.ts';
import type { RollerModelId } from '../src/shared/roller-catalog.ts';
import { COURSES, createTrackLayout, createTrackView } from '../src/track/index.ts';
import { RollerView } from '../src/vehicles/rollers/roller-view.ts';

/**
 * Real courses, real physics, a robot at the wheel. Query parameters, besides `ride`:
 *   course=<id>          default coast
 *   shots=<from>/<kmh>/<seconds>/<camera>,...   camera: chase, eye, side or front; one picture each
 *   kick=<seconds>       hit hard enough to wreck it after this long
 *   hang=1, coast=1      hold the handbrake, or nothing at all
 *   lateral=<metres>     start this far to the right of the middle
 */
export async function road(app: HTMLElement, params: URLSearchParams): Promise<object> {
  const id = (params.get('ride')?.split(',')[0] ?? 'hamster_ball') as RollerModelId;
  const spec = COURSES.find((c) => c.id === (params.get('course') ?? 'coast'))!;
  const shots = (params.get('shots') ?? '60/60/2/chase').split(',').map((s) => s.split('/'));
  const cols = Number(params.get('cols') ?? Math.min(3, shots.length));
  const [w, h] = [Math.floor(innerWidth / cols), Math.floor(innerHeight / Math.ceil(shots.length / cols))];
  app.style.cssText = `width:${w}px;height:${h}px`;
  const renderer = createRenderer(app);
  renderer.setPixelRatio(1);
  renderer.setSize(w, h);
  const look = createLook(renderer);
  const track = createTrackLayout(1, spec);
  const course = createTrackView(track, renderer);
  const physics = await createRollerPhysics(track);
  const view = new RollerView(id);
  view.isOnSnow = spec.id === 'cold_shoulder';
  view.isWet = spec.id === 'monsoon_gorge' || spec.id === 'lightning_alley';
  const judge = new RunJudge(track);
  // As in the game: whoever is thrown out takes the camera and the road along.
  const subject = new Subject();
  const rig = new CameraRig(renderer.domElement, track, () => judge.cursor);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(course.fog.color, course.fog.near, course.fog.far);
  scene.environment = course.environment;
  scene.add(course.root, view.root, view.effects);
  look.adopt(scene);
  look.resize(w, h, 1);
  await look.ready;
  const inner = new THREE.PerspectiveCamera(70, w / h, 0.06, 5000);
  const paper = document.createElement('canvas');
  Object.assign(paper, { width: innerWidth, height: innerHeight });
  const ctx = paper.getContext('2d')!;
  ctx.font = '700 15px sans-serif';
  const kick = Number(params.get('kick') ?? 0);
  const log: object[] = [];

  shots.forEach(([from, kmh, seconds, how], i) => {
    const pilot = createRollerAutopilot(track, id, { cruiseKmh: Number(kmh), rampKmh: Number(kmh) });
    physics.reset(ROLLER_STOCK[id], { distanceMeters: Number(from), lateral: Number(params.get('lateral') ?? 0), speedKmh: Number(kmh) });
    physics.drainImpacts();
    judge.reset();
    subject.reset();
    judge.cursor = Number(from);
    view.repair();
    view.setCockpitView(how === 'eye');
    course.resetProps();
    rig.startDriving('chase', physics.vehicle);
    const frames = Math.round(Number(seconds) * 60);
    const turns = { eye: 0, shell: 0 };
    const last = new THREE.Quaternion();
    for (let f = 0; f < frames; f++) {
      const input = params.has('coast') ? { throttle: 0, brake: 0, steer: 0, handbrake: false } : pilot.drive(physics.vehicle);
      if (params.has('hang')) input.handbrake = true;
      physics.step(1 / 60, input);
      if (kick > 0 && f === Math.round(kick * 60)) physics['harm'].explode(300, physics['body']);
      for (const hit of physics.drainImpacts()) view.applyImpact(hit);
      const seen = subject.follow(1 / 60, physics.vehicle);
      judge.update(1 / 60, physics.vehicle, physics.damage, seen);
      course.syncProps(physics.movedProps);
      view.update(1 / 60, physics.vehicle, physics.damage);
      course.update(1 / 60, seen.position, judge.cursor, physics.vehicle);
      rig.update(1 / 60, seen);
      if (f > 0) turns.eye = Math.max(turns.eye, last.angleTo(view.eye.rotation) * 60);
      last.copy(view.eye.rotation);
      turns.shell = Math.max(turns.shell, Math.abs(physics.vehicle.roller.spin));
      if (f < frames - 2) continue;
      const camera = how === 'chase' ? rig.camera : inner;
      const { roller } = physics.vehicle;
      if (how === 'eye') {
        inner.position.copy(view.eye.position);
        inner.quaternion.copy(view.eye.rotation);
        inner.fov = view.eye.fov;
      } else if (how !== 'chase') {
        const at = new THREE.Vector3().copy((roller.outside ?? roller.carriage).position as THREE.Vector3);
        inner.position.set(...(how === 'front' ? [1.6, 0.8, -5] : [4.6, 0.7, -1.4]) as [number, number, number]).applyAxisAngle(new THREE.Vector3(0, 1, 0), view['heading']).add(at);
        inner.position.y = Math.max(inner.position.y, at.y);
        inner.fov = 38;
        inner.lookAt(at);
      }
      inner.updateProjectionMatrix();
      camera.updateMatrixWorld();
      look.render(scene, camera);
    }
    const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
    ctx.drawImage(renderer.domElement, x, y, w, h);
    const { vehicle: v, damage } = physics;
    const label = `${how}, ${Math.round(v.speedKmh)} km/h, ${v.roller.passenger}, ${Math.round(damage.totaledPercent)} %`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(x, y, ctx.measureText(label).width + 16, 26);
    ctx.fillStyle = '#111';
    ctx.fillText(label, x + 8, y + 18);
    // Fastest turn of the picture against that of the shell, degrees a second.
    log.push({ at: Math.round(judge.cursor), eye: Math.round(THREE.MathUtils.radToDeg(turns.eye)), shell: Math.round(THREE.MathUtils.radToDeg(turns.shell)) });
  });
  paper.style.cssText = 'position:fixed;inset:0';
  document.body.append(paper);
  return log;
}
