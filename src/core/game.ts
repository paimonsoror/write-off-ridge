import * as THREE from 'three';
import type {
  CameraMode,
  DriverInput,
  HudFrame,
  LostPartEvent,
  PhysicsEngine,
  RollingStart,
  RunOutcome,
  RunSummary,
  RunTelemetry,
  TrackLayout,
  VehicleConfig,
  VehicleState,
} from '../shared/contract.ts';
import { CAMERA_MODES, MOD_SLOTS, clampConfig } from '../shared/contract.ts';
import type { TrackView, VehicleView } from '../shared/view-contract.ts';
import { createPhysics } from '../physics/index.ts';
import { createTrackLayout, createTrackView } from '../track/index.ts';
import { createGameUi } from '../ui/index.ts';
import { VEHICLE_CATALOG, VEHICLE_ORDER } from '../shared/vehicle-catalog.ts';
import { resolveVehicle, type ResolvedVehicle } from '../mods/index.ts';
import { createVehicleView } from '../vehicles/index.ts';
import { AdaptiveQuality } from './adaptive-quality.ts';
import { createAutopilot, type Autopilot } from './autopilot.ts';
import { GameAudio } from './audio.ts';
import { CameraRig } from './camera-rig.ts';
import { KeyboardInput } from './input.ts';
import { createLook } from '../look/index.ts';
import type { Look } from '../look/index.ts';
import { createRenderer } from './renderer.ts';
import { ReplayPlayer, ReplayRecorder, createReplayState, type ReplaySink } from './replay.ts';
import { RunJudge } from './run-judge.ts';
import { SaveData } from './save-data.ts';
import { StuntTracker } from './stunt-tracker.ts';
import { TITLE_SHOTS } from './title-shots.ts';

type Phase = 'title' | 'garage' | 'countdown' | 'racing' | 'ending' | 'summary' | 'replay';

const COUNTDOWN_STEP_S = 0.65;
/** How long the ending plays before the summary. A wreck instead plays until the car stops moving. */
const ENDING_S: Readonly<Record<RunOutcome, number>> = {
  finished: 2.6,
  wrecked: 10,
  stranded: 1.6,
  overboard: 11,
  retired: 0,
};
const WRECK_MIN_S = 2.2;
const WRECK_REST_S = 0.7;
const WRECK_SLOW_MOTION_S = 1;
/** Keeps the staged crashes in the top half of the title screen, above the lettering. */
const TITLE_LIFT = 0.25;
/** How long the engine revs after picking a car or exhaust. */
const REV_S = 2.6;
const REPLAY_LEAD_S = 1.6;
const REPLAY_TAIL_S = 1.4;
const REPLAY_MAX_S = 14;
const IDLE_INPUT: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const HOLD_INPUT: DriverInput = { throttle: 0, brake: 1, steer: 0, handbrake: true };
const STOP_INPUT: DriverInput = { throttle: 0, brake: 0.7, steer: 0, handbrake: false };

export class Game {
  phase: Phase = 'title';
  /** Replaces the keyboard when set. Used by the debug autopilot. */
  driver: (() => DriverInput) | null = null;

  /** Enter on the title screen; the intro owns the way out. */
  onTitleConfirm: (() => void) | null = null;
  onMutedChange: ((muted: boolean) => void) | null = null;
  /** Covers the screen while the scene changes between garage, road and results. */
  coverScreen: (swap: () => void) => Promise<void> = async (swap) => swap();

  readonly renderer: THREE.WebGLRenderer;
  readonly physics: PhysicsEngine;
  readonly track: TrackLayout;
  readonly quality: AdaptiveQuality;

  private readonly stage: HTMLElement;
  private readonly scene = new THREE.Scene();
  /** Null draws the plain materials, for comparing cost and pictures. */
  private readonly look: Look | null;
  /** Kept so the shaders every car shares stay loaded while cars are swapped. */
  private readonly warmCars: VehicleView[] = [];
  private readonly trackView: TrackView;
  private readonly rig: CameraRig;
  private readonly input: KeyboardInput;
  private readonly audio: GameAudio;
  private readonly save = new SaveData();
  private readonly ui: ReturnType<typeof createGameUi>;
  private readonly resizeObserver: ResizeObserver;

  private view: VehicleView | null = null;
  private fitted: ResolvedVehicle;
  private config: VehicleConfig;
  private lastFrameMs = 0;
  private countdown = 0;
  private countdownShown = 0;
  private endingFor = 0;
  private restFor = 0;
  /** Seconds since the start, still running while a wreck tumbles. The replay's time base. */
  private clock = 0;
  private cameraMode: CameraMode;
  private readonly stunts = new StuntTracker();
  private readonly recorder = new ReplayRecorder();
  private replay: ReplayPlayer | null = null;
  private replayCamera: CameraMode = 'trackside';
  private replayCursor = 0;
  private summary: RunSummary | null = null;
  private hasShownRightingHint = false;
  private isRightingHintUp = false;
  private isCovering = false;
  private revFor = 0;
  private readonly revState = createReplayState();
  private titleShot = -1;
  private titleLeft = 0;
  private titleDriver: Autopilot | null = null;
  private outcome: RunOutcome = 'retired';
  private readonly judge: RunJudge;

  private readonly telemetry: RunTelemetry;
  private readonly hud: HudFrame;

  /**
   * Builds everything in steps, giving the browser a frame between them so the loading screen can
   * keep up. Starts on the title screen.
   */
  static async create(
    stage: HTMLElement,
    uiRoot: HTMLElement,
    onProgress: (fraction: number, label: string) => void = () => {},
    isInked = true,
  ): Promise<Game> {
    const breathe = async (fraction: number, label: string) => {
      onProgress(fraction, label);
      await nextFrame();
    };
    await breathe(0.2, 'Surveying the mountain');
    const track = createTrackLayout();
    await breathe(0.3, 'Pouring the concrete');
    const physics = await createPhysics(track);
    await breathe(0.4, 'Planting the palm trees');
    const game = new Game(stage, uiRoot, track, physics, isInked);
    // The graphics driver compiles shaders on its own threads while the cars are being built.
    const warming = [game.compileShaders()];
    // The first build of each car is the slow one; do it now rather than mid-game.
    for (const [i, modelId] of VEHICLE_ORDER.entries()) {
      await breathe(0.55 + (i / VEHICLE_ORDER.length) * 0.4, `Polishing the ${VEHICLE_CATALOG[modelId].name}`);
      warming.push(game.warmUp(createVehicleView(modelId)));
    }
    // Opening the sound device for the first time takes most of a second. It stays silent until a key press.
    game.audio.start();
    await breathe(0.96, 'Filling in the forms');
    game.nextTitleShot();
    await Promise.all([...warming, game.compileShaders()]);
    for (const car of game.warmCars.splice(1)) car.dispose();
    game.start();
    await nextFrame();
    await breathe(1, 'Ready');
    return game;
  }

  private constructor(stage: HTMLElement, uiRoot: HTMLElement, track: TrackLayout, physics: PhysicsEngine, isInked: boolean) {
    this.stage = stage;
    this.track = track;
    this.physics = physics;
    this.config = this.save.config;
    this.fitted = resolveVehicle(this.config);
    this.judge = new RunJudge(track);
    this.cameraMode = this.save.camera;

    this.renderer = createRenderer(stage);
    this.look = isInked ? createLook(this.renderer) : null;
    this.trackView = createTrackView(track, this.renderer);
    this.scene.add(this.trackView.root);
    this.scene.environment = this.trackView.environment;
    const { color, near, far } = this.trackView.fog;
    this.scene.fog = new THREE.Fog(color, near, far);

    this.rig = new CameraRig(this.renderer.domElement, track, () =>
      this.phase === 'replay' ? this.replayCursor : this.judge.cursor,
    );
    this.quality = new AdaptiveQuality(this.renderer, () => this.resize());
    this.audio = new GameAudio(this.save.muted);

    this.telemetry = {
      speedKmh: 0,
      gear: 0,
      distanceMeters: 0,
      trackLengthMeters: track.lengthMeters,
      currentZone: track.zoneAt(0).name,
      totaledPercent: 0,
      isFinished: false,
      isWrecked: false,
    };
    this.hud = {
      ...this.telemetry,
      rpm01: 0,
      elapsedSeconds: 0,
      isAirborne: false,
      airTimeSeconds: 0,
      brakeHeat01: 0,
      damage: physics.damage,
      liveStunt: null,
      lastStunt: null,
      stuntPoints: 0,
    };

    this.ui = createGameUi(uiRoot, {
      onConfigChange: (config) => this.preview(config),
      onLaunch: (config) => {
        this.config = clampConfig(config);
        this.launchFromGarage();
      },
      onRestart: () => this.launch(),
      onFinishRun: () => this.finishRun('retired'),
      onTweak: () => this.cover(() => this.enterGarage()),
      onToggleMute: (muted) => this.setMuted(muted),
      onCycleCamera: () => this.cycleCamera(),
      onWatchReplay: () => this.watchReplay(),
      onExitReplay: () => this.exitReplay(),
    });
    this.input = new KeyboardInput({
      onRestart: () => {
        if (this.phase !== 'garage' && this.phase !== 'title') this.launch();
      },
      onConfirm: () => {
        if (this.phase === 'title') this.onTitleConfirm?.();
        else if (this.phase === 'garage') this.launchFromGarage();
        else if (this.phase === 'summary' || this.phase === 'replay') this.launch();
      },
      onFinish: () => (this.phase === 'replay' ? this.exitReplay() : this.finishRun('retired')),
      onToggleMute: () => this.toggleMuted(),
      onCycleCamera: () => this.cycleCamera(),
      onWatchReplay: () => (this.phase === 'replay' ? this.exitReplay() : this.watchReplay()),
    });

    this.ui.setMuted(this.audio.muted);
    this.ui.setCamera(this.cameraMode);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(stage);
    this.resize();
  }

  private start(): void {
    this.rig.drivingLift = TITLE_LIFT;
    this.rig.resize(this.stage.clientWidth, this.stage.clientHeight);
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  private async compileShaders(): Promise<void> {
    this.look?.adopt(this.scene);
    await this.renderer.compileAsync(this.scene, this.rig.camera);
  }

  private async warmUp(car: VehicleView): Promise<void> {
    this.warmCars.push(car);
    const parts = new THREE.Group().add(car.root, car.effects);
    this.look?.adopt(parts);
    await this.renderer.compileAsync(parts, this.rig.camera, this.scene);
  }

  // ------------------------------------------------------------ phases

  /** Cut to the next staged crash behind the title screen. */
  private nextTitleShot(): void {
    this.titleShot = (this.titleShot + 1) % TITLE_SHOTS.length;
    const shot = TITLE_SHOTS[this.titleShot]!;
    this.titleLeft = shot.seconds;
    this.titleDriver = createAutopilot(this.track, shot.driver);
    this.resetRun(shot.config, shot.start);
    this.rig.startDriving(shot.camera, this.physics.vehicle);
  }

  private playTitle(dt: number): void {
    this.titleLeft -= dt;
    if (this.titleLeft <= 0) this.nextTitleShot();
    const { vehicle, damage } = this.physics;
    this.physics.step(dt, damage.isWrecked ? IDLE_INPUT : this.titleDriver!.drive(vehicle));
    const view = this.ensureView();
    for (const hit of this.physics.drainImpacts()) {
      view.applyImpact(hit);
      if (hit.kind !== 'scrape') this.rig.kick(hit.severity * 0.6);
    }
    for (const part of this.physics.drainLostParts()) view.losePart(part);
    this.trackView.syncProps(this.physics.movedProps);
    this.judge.follow(vehicle);
    view.update(dt, vehicle, damage);
  }

  /** Browsers only allow sound after a click or key press, so call this straight from one. */
  unlockAudio(): void {
    this.audio.start();
  }

  private launchFromGarage(): void {
    this.unlockAudio();
    this.cover(() => this.launch());
  }

  /** Change scenes behind a wipe. Ignores requests that arrive while one is under way. */
  private cover(swap: () => void): void {
    if (this.isCovering) return;
    this.isCovering = true;
    void this.coverScreen(() => {
      this.isCovering = false;
      swap();
    });
  }

  enterGarage(): void {
    this.phase = 'garage';
    this.rig.drivingLift = 0;
    this.input.isDriving = false;
    this.audio.silence();
    this.resetRun();
    this.preview(this.config);
    this.ui.showGarage({ ...this.config });
    this.rig.startOrbit({ radius: 9.4, height: 1.7, spin: 0.16, angle: Math.PI * 0.82 });
    this.frameGarage();
  }

  /** Centre the car in whatever the form and the car cards leave free. */
  private frameGarage(): void {
    const { left, top, right, bottom } = this.ui.carArea();
    this.rig.frameOrbit({
      radius: 9.4 * Math.max(1, 0.45 / Math.max(0.2, bottom - top)),
      screenShift: (left + right) / 2 - 0.5,
      screenLift: 0.5 - (top + bottom) / 2,
    });
  }

  private preview(config: VehicleConfig): void {
    const before = this.fitted.base;
    this.config = clampConfig(config);
    this.save.config = this.config;
    this.fitted = resolveVehicle(this.config);
    this.ensureView(this.config).showStatic(this.track.spawn, this.fitted.config);
    if (before.modelId !== this.config.modelId || before.mods?.exhaust !== this.config.mods?.exhaust) this.blipThrottle();
  }

  /** Let the player hear a newly chosen car or exhaust. */
  private blipThrottle(): void {
    if (this.phase !== 'garage') return;
    this.audio.start();
    this.audio.setInside(false);
    this.audio.setEngine(this.fitted.sound);
    this.revFor = REV_S;
  }

  /** Two stabs of the throttle, then quiet. */
  private playRev(dt: number): void {
    if (this.revFor <= 0) return;
    this.revFor -= dt;
    const t = REV_S - this.revFor;
    const isPressed = t < 0.32 || (t > 0.75 && t < 1.25);
    const v = this.revState.vehicle;
    v.throttle = isPressed ? 1 : 0;
    v.rpm01 += ((isPressed ? 0.95 : 0.04) - v.rpm01) * (1 - Math.exp(-(isPressed ? 5.5 : 3.2) * dt));
    this.audio.update(v, true);
    if (this.revFor <= 0) this.audio.silence();
  }

  private launch(): void {
    this.save.config = this.config;
    this.audio.start();
    this.revFor = 0;
    this.resetRun();
    this.phase = 'countdown';
    this.countdown = 0;
    this.countdownShown = 0;
    this.input.isDriving = true;
    this.useDrivingCamera(this.cameraMode, this.physics.vehicle);
    this.ui.setCamera(this.cameraMode);
    this.ui.showHud(this.track.zones, this.track.lengthMeters);
  }

  private resetRun(config = this.config, start?: RollingStart): void {
    this.physics.reset(config, start);
    this.physics.drainImpacts();
    this.physics.drainLostParts();
    this.fitted = resolveVehicle(config);
    this.audio.setEngine(this.fitted.sound);
    this.ensureView(config).repair();
    this.trackView.resetProps();
    this.judge.reset();
    if (start) this.judge.cursor = start.distanceMeters;
    this.stunts.reset();
    this.recorder.reset();
    this.replay = null;
    this.summary = null;
    this.clock = 0;
    this.hasShownRightingHint = this.isRightingHintUp = false;
    this.ensureView().setCockpitView(false);
    this.telemetry.distanceMeters = 0;
    this.telemetry.isFinished = false;
    this.telemetry.isWrecked = false;
  }

  private finishRun(outcome: RunOutcome): void {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    this.phase = 'ending';
    this.outcome = outcome;
    this.endingFor = 0;
    this.restFor = 0;
    if (outcome === 'finished') this.ui.flash('Finish', 1800);
    else if (outcome === 'wrecked') this.ui.flash('Totaled', 1800);
    else if (outcome === 'stranded') this.ui.flash('Stranded', 1400);
    else if (outcome === 'overboard') this.ui.flash('Over the edge', 1800);
  }

  private showSummary(): void {
    this.phase = 'summary';
    this.input.isDriving = false;
    this.audio.silence();
    const { modelId } = this.config;
    const best = this.save.record(modelId);
    this.stunts.flush(this.clock, this.physics.damage);
    this.summary = {
      outcome: this.outcome,
      config: { ...this.config },
      telemetry: { ...this.telemetry },
      damage: { ...this.physics.damage, zones: { ...this.physics.damage.zones } },
      elapsedSeconds: this.judge.elapsed,
      topSpeedKmh: this.judge.topSpeedKmh,
      longestAirSeconds: this.judge.longestAirSeconds,
      previousBestMeters: best.bestMeters,
      previousBestTotaled: best.bestTotaled,
      stunts: this.stunts.ranked(),
      stuntPoints: this.stunts.points,
      previousBestStuntPoints: best.bestStuntPoints,
      canReplay: this.pickHighlight() !== null,
    };
    this.save.submit(
      modelId,
      this.telemetry.distanceMeters,
      this.telemetry.totaledPercent,
      this.outcome === 'finished',
      this.stunts.points,
    );
    this.presentSummary(this.summary);
  }

  private presentSummary(summary: RunSummary): void {
    this.ensureView().setCockpitView(false);
    this.ui.showPostRun(summary);
    // The claim sheet covers the left side, so park the wreck in the clear space beside it.
    this.rig.startOrbit({ radius: 8.5, height: 2.4, spin: 0.2, screenShift: 0.28 });
  }

  // ------------------------------------------------------------ cameras and replay

  private useDrivingCamera(mode: CameraMode, state: VehicleState): void {
    this.ensureView().setCockpitView(mode === 'cockpit');
    this.audio.setInside(mode === 'cockpit');
    this.rig.startDriving(mode, state);
  }

  private cycleCamera(): void {
    if (this.phase === 'title' || this.phase === 'garage' || this.phase === 'summary') return;
    const isReplay = this.phase === 'replay';
    const current = isReplay ? this.replayCamera : this.cameraMode;
    const next = CAMERA_MODES[(CAMERA_MODES.findIndex((c) => c.mode === current) + 1) % CAMERA_MODES.length]!.mode;
    if (isReplay) this.replayCamera = next;
    else {
      this.cameraMode = next;
      this.save.camera = next;
    }
    this.useDrivingCamera(next, isReplay ? this.replay!.state.vehicle : this.physics.vehicle);
    this.ui.setCamera(next);
  }

  /** The best stunt of the run, or failing that the hardest hit. */
  private pickHighlight(): { start: number; end: number; label: string } | null {
    const stunt = this.stunts.ranked()[0];
    if (stunt) {
      const start = stunt.startS - REPLAY_LEAD_S;
      return { start, end: Math.min(stunt.endS + REPLAY_TAIL_S, start + REPLAY_MAX_S), label: stunt.label };
    }
    const worst = this.recorder.impacts
      .filter((i) => i.event.severity > 0.25)
      .toSorted((a, b) => b.event.damagePoints - a.event.damagePoints)[0];
    if (!worst) return null;
    return { start: worst.time - 2.2, end: worst.time + 2.4, label: 'The expensive bit' };
  }

  private watchReplay(): void {
    const clip = this.phase === 'summary' ? this.pickHighlight() : null;
    if (!clip) return;
    const view = this.ensureView();
    view.repair();
    this.trackView.resetProps();
    this.replay = new ReplayPlayer(this.recorder, clip.start, clip.end);
    this.audio.setEngine(this.fitted.sound);
    this.replay.catchUp(this.quietSink(view));

    const { vehicle } = this.replay.state;
    this.replayCursor = this.track.locate(vehicle.position).distance;
    this.phase = 'replay';
    this.replayCamera = 'trackside';
    this.useDrivingCamera('trackside', vehicle);
    this.rig.frameShot(this.focusOf(clip.start, clip.end));
    this.ui.setCamera('trackside');
    this.ui.showReplay(clip.label);
  }

  /** Where along the course to stand to see a clip: just past its hardest hit. */
  private focusOf(start: number, end: number): number {
    const hits = this.recorder.impacts.filter((i) => i.time >= start && i.time <= end);
    const hardest = hits.toSorted((a, b) => b.event.severity - a.event.severity)[0];
    const point = hardest?.event.worldPoint ?? this.replay!.state.vehicle.position;
    return this.track.locate(point).distance + 14;
  }

  /** Brings the car up to date with the recording, without sound or camera shake. */
  private quietSink(view: VehicleView): ReplaySink {
    return {
      onImpact: (hit) => view.applyImpact(hit),
      onLostPart: (part) => {
        view.losePart(part);
        if (this.isExhaust(part)) this.audio.setEngine(this.fitted.soundOpen);
      },
      onProps: (props) => this.trackView.syncProps(props),
    };
  }

  private isExhaust({ partId }: LostPartEvent): boolean {
    return this.fitted.parts.some((p) => p.id === partId && p.slot === 'exhaust');
  }

  /** A bolt-on tears off in front of the player. */
  private losePart(view: VehicleView, part: LostPartEvent): void {
    view.losePart(part);
    if (part.blast01) {
      this.audio.explode();
      this.rig.kick(0.5 + part.blast01 * 0.5);
    } else this.audio.snap();
    if (this.isExhaust(part)) this.audio.setEngine(this.fitted.soundOpen);
  }

  private exitReplay(): void {
    if (this.phase !== 'replay' || !this.replay || !this.summary) return;
    const view = this.ensureView();
    this.replay.finish(this.quietSink(view));
    this.replay = null;
    this.audio.silence();
    this.phase = 'summary';
    this.presentSummary(this.summary);
  }

  private playReplay(dt: number): void {
    const replay = this.replay!;
    const view = this.ensureView();
    replay.advance(dt, {
      onImpact: (hit) => {
        view.applyImpact(hit);
        this.audio.impact(hit);
        if (hit.kind !== 'scrape') this.rig.kick(hit.severity);
      },
      onLostPart: (part) => this.losePart(view, part),
      onProps: (props) => this.trackView.syncProps(props),
    });
    const { vehicle, damage } = replay.state;
    this.replayCursor = this.track.locate(vehicle.position, this.replayCursor).distance;
    view.update(dt * replay.rate, vehicle, damage);
    this.audio.update(vehicle, !damage.isWrecked);
    this.trackView.update(dt, vehicle.position, this.replayCursor);
    this.rig.update(dt, vehicle);
    if (replay.isOver) this.exitReplay();
  }

  // ------------------------------------------------------------ frame

  private frame(now: number): void {
    const frameMs = this.lastFrameMs === 0 ? 16 : now - this.lastFrameMs;
    this.lastFrameMs = now;
    if (this.phase === 'racing') this.quality.sample(frameMs);
    const dt = Math.min(frameMs / 1000, 0.1);

    if (this.phase === 'replay') this.playReplay(dt);
    else {
      if (this.phase === 'title') this.playTitle(dt);
      else if (this.phase === 'garage') this.playRev(dt);
      else this.simulate(dt);
      const state = this.physics.vehicle;
      this.trackView.update(dt, state.position, this.judge.cursor);
      this.rig.update(dt, state);
    }
    (this.look ?? this.renderer).render(this.scene, this.rig.camera);
  }

  private simulate(frameDt: number): void {
    // A short slow-motion beat sells the final hit.
    const slowed = this.phase === 'ending' && this.outcome === 'wrecked' && this.endingFor < WRECK_SLOW_MOTION_S;
    const dt = slowed ? frameDt * 0.35 : frameDt;

    this.physics.step(dt, this.chooseInput(frameDt));

    const { vehicle, damage } = this.physics;
    const view = this.ensureView();
    const isRecording = this.phase === 'racing' || this.phase === 'ending';
    if (isRecording) this.clock += dt;
    for (const hit of this.physics.drainImpacts()) {
      view.applyImpact(hit);
      if (isRecording) {
        this.recorder.recordImpact(this.clock, hit);
        this.stunts.onImpact(hit, this.clock, this.judge.distance);
      }
      this.audio.impact(hit);
      if (hit.kind !== 'scrape') this.rig.kick(hit.severity);
    }
    for (const part of this.physics.drainLostParts()) {
      if (isRecording) this.recorder.recordLostPart(this.clock, part);
      this.losePart(view, part);
    }
    this.trackView.syncProps(this.physics.movedProps);
    view.update(dt, vehicle, damage);
    this.audio.update(vehicle, !damage.isWrecked && this.phase !== 'summary');
    if (this.phase === 'summary') return;
    if (isRecording) {
      this.recorder.record(this.clock, vehicle, damage, this.physics.movedProps);
      this.stunts.update(dt, vehicle, damage, this.clock, this.judge.distance);
    }

    if (this.phase === 'racing') {
      const outcome = this.judge.update(dt, vehicle, damage);
      this.telemetry.isFinished = outcome === 'finished';
      if (this.judge.flippedFor > 0.6 && !this.hasShownRightingHint) {
        this.hasShownRightingHint = this.isRightingHintUp = true;
        this.ui.flash('Hold left or right to roll over', 2200);
      }
      if (this.isRightingHintUp && !vehicle.isUpsideDown) {
        this.isRightingHintUp = false;
        this.ui.flash('', 1);
      }
      this.updateTelemetry();
      if (outcome) this.finishRun(outcome);
      return;
    }
    this.judge.follow(vehicle);
    this.updateTelemetry();
    if (this.phase === 'ending') {
      this.endingFor += frameDt;
      const { linearVelocity: v, angularVelocity: w } = vehicle;
      const isStill = Math.hypot(v.x, v.y, v.z) < 1.2 && Math.hypot(w.x, w.y, w.z) < 0.4;
      this.restFor = isStill ? this.restFor + frameDt : 0;
      const isTumbling = this.outcome === 'wrecked' || this.outcome === 'overboard';
      const isDone = isTumbling && this.endingFor > WRECK_MIN_S && this.restFor > WRECK_REST_S;
      if (isDone || this.endingFor >= ENDING_S[this.outcome]) this.showSummary();
    }
  }

  private chooseInput(dt: number): DriverInput {
    switch (this.phase) {
      case 'countdown': {
        this.countdown += dt;
        const step = Math.floor(this.countdown / COUNTDOWN_STEP_S) + 1;
        if (step !== this.countdownShown) {
          this.countdownShown = step;
          this.ui.flash(step <= 3 ? String(4 - step) : 'Go', step <= 3 ? 600 : 800);
          this.audio.beep(step > 3);
          if (step > 3) this.phase = 'racing';
        }
        return HOLD_INPUT;
      }
      case 'racing':
        return this.driver ? this.driver() : this.input.read();
      case 'ending':
      case 'summary':
        return this.outcome === 'finished' || this.outcome === 'retired' ? STOP_INPUT : IDLE_INPUT;
      default:
        return IDLE_INPUT;
    }
  }

  private updateTelemetry(): void {
    const { vehicle, damage } = this.physics;
    const { judge, telemetry: t, hud } = this;
    t.speedKmh = vehicle.speedKmh;
    t.gear = vehicle.gear;
    t.distanceMeters = judge.distance;
    t.currentZone = this.track.zoneAt(judge.cursor).name;
    t.totaledPercent = damage.totaledPercent;
    t.isWrecked = damage.isWrecked;

    Object.assign(hud, t);
    hud.rpm01 = vehicle.rpm01;
    hud.elapsedSeconds = judge.elapsed;
    hud.isAirborne = vehicle.isAirborne;
    hud.airTimeSeconds = vehicle.airTimeSeconds;
    hud.brakeHeat01 = vehicle.brakeHeat01;
    hud.damage = damage;
    hud.nitrous01 = vehicle.nitrous01;
    hud.isBoosting = vehicle.isBoosting;
    hud.liveStunt = this.stunts.live;
    hud.lastStunt = this.stunts.last;
    hud.stuntPoints = this.stunts.points;
    this.ui.updateHud(hud);
  }

  // ------------------------------------------------------------ helpers

  /** The view for a model; the title screen shows cars other than the player's. */
  private ensureView({ modelId, mods = {} }: VehicleConfig = this.phase === 'title' ? TITLE_SHOTS[this.titleShot]!.config : this.config): VehicleView {
    if (this.view?.modelId === modelId && MOD_SLOTS.every((slot) => this.view!.mods[slot] === mods[slot])) return this.view;
    if (this.view) {
      this.scene.remove(this.view.root, this.view.effects);
      this.view.dispose();
    }
    this.view = createVehicleView(modelId, mods);
    this.scene.add(this.view.root, this.view.effects);
    this.rig.mounts = this.view.mounts;
    return this.view;
  }

  get isMuted(): boolean {
    return this.audio.muted;
  }

  toggleMuted(): void {
    this.setMuted(!this.audio.muted);
  }

  private setMuted(muted: boolean): void {
    this.audio.muted = muted;
    this.save.muted = muted;
    this.ui.setMuted(muted);
    this.onMutedChange?.(muted);
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.rig.resize(w, h);
    if (this.phase === 'garage') this.frameGarage();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.rig.dispose();
    this.audio.dispose();
    this.ui.dispose();
    this.view?.dispose();
    for (const car of this.warmCars) car.dispose();
    this.look?.dispose();
    this.trackView.dispose();
    this.physics.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
