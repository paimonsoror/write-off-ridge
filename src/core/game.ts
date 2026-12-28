import * as THREE from 'three';
import type {
  CameraMode,
  DamageState,
  DriverInput,
  GameUi,
  HudFrame,
  LostPartEvent,
  PhysicsEngine,
  RollingStart,
  RunOutcome,
  RunSummary,
  RunTelemetry,
  TrackLayout,
  UiCallbacks,
  Vec3,
  VehicleConfig,
  VehicleState,
} from '../shared/contract.ts';
import { CAMERA_MODES, MOD_SLOTS } from '../shared/contract.ts';
import type { TrackView, VehicleView } from '../shared/view-contract.ts';
import { clampConfig, isRide, isRoller, reachOf, specOf } from '../shared/vehicle-catalog.ts';
import { resolveVehicle, type ResolvedVehicle } from '../mods/index.ts';
import { COURSES } from '../track/index.ts';
import { createVehicleView } from '../vehicles/index.ts';
import { CATAPULT_KMH, CRASH_CONFIG, scoreSession } from '../crash/index.ts';
import { AdaptiveQuality } from './adaptive-quality.ts';
import { createAutopilot, type Autopilot } from './autopilot.ts';
import { GameAudio } from './audio.ts';
import { CameraRig } from './camera-rig.ts';
import { createDestination, createHighway, disposeCourse, resetCourse, type Course, type StageRun } from './course.ts';
import type { CrashRun } from './crash-run.ts';
import { group } from '../ui/format.ts';
import { KeyboardInput, type InputSource } from './input.ts';
import { frameWreck, takeEvidence } from '../look/evidence.ts';
import { STYLES, createLook } from '../look/index.ts';
import type { FilmStyle, Look, StyleName } from '../look/index.ts';
import { Marquee } from '../look/marquee.ts';
import { createRenderer } from './renderer.ts';
import { ReplayPlayer, ReplayRecorder, createReplayState, type ReplaySink } from './replay.ts';
import type { RunJudge } from './run-judge.ts';
import { SaveData } from './save-data.ts';
import { Subject } from './subject.ts';
import { Leaderboard } from './leaderboard.ts';
import { RunScore } from './score.ts';
import { rollerWatchers } from './score-rollers.ts';
import { PLUNGE_M, StuntTracker } from './stunt-tracker.ts';
import { TITLE_SHOTS } from './title-shots.ts';

/** `lobby`: loaded, and waiting for `go` without drawing anything. */
type Phase = 'lobby' | 'title' | 'garage' | 'countdown' | 'racing' | 'ending' | 'summary' | 'replay';

export interface GameSetup {
  /** The screens around the game. */
  createUi(container: HTMLElement, callbacks: UiCallbacks): GameUi;
  /** Null draws the plain materials. */
  style?: StyleName | null;
  onProgress?(fraction: number, label: string): void;
  handheld?: Handheld;
}

/** What is different on a phone: thumbs, a small screen, little power, and somebody with a minute to spare. */
export interface Handheld {
  /** The only place that gets built at first, or null for the mountain the garage stands on. No race behind a title. */
  readonly startAt: string | null;
  /** Where the next run goes. */
  readonly next: string | null;
  /** Drives for as long as no key is held. */
  readonly thumbs: InputSource;
  /** See `CameraRig.across`. */
  readonly across: NonNullable<CameraRig['across']>;
  /** What to do without when the phone is too slow, before the picture gets coarser. The last one is the barest. */
  readonly sparing: readonly FilmStyle['spare'][];
}

/** Said while the graphics driver does the work. */
const FORMS = 'Filling in the forms';
const COUNTDOWN_STEP_S = 0.65;
/** How long the ending plays before the summary. A wreck instead plays until the car stops moving. */
const ENDING_S: Readonly<Record<RunOutcome, number>> = {
  finished: 2.6,
  wrecked: 10,
  stranded: 1.6,
  overboard: 11,
  thrown: 1.6,
  retired: 0,
};
const WRECK_MIN_S = 2.2;
const WRECK_REST_S = 0.7;
const WRECK_SLOW_MOTION_S = 1;
/** Keeps the staged crashes in the top half of the title screen, above the lettering. */
const TITLE_LIFT = 0.25;
/** How long the engine revs after picking a car or exhaust. */
const REV_S = 2.6;
/** Time slows down for a moment as a jump comes down, long enough to see on what. */
const TOUCHDOWN_SLOW_S = 0.9;
const TOUCHDOWN_RATE = 0.35;
/** And when somebody leaves the saddle. */
const THROW_SLOW_S = 1.1;
/** The stage judge already waits for the wreck to settle. */
const STAGE_ENDING_S = 1.3;
/** The last wreck of a crash test has come to rest already, and its points are up on the screen. */
const CRASH_ENDING_S = 2.2;
const ROUND_SHOWN_MS = 2300;
const CRASH_SLOW_S = 0.7;
const AIRBAG_SLOW_S = 0.6;
/** How close to the far end of a landing strip a car is stopped. */
const LAND_END_M = 7;
const REPLAY_LEAD_S = 1.6;
const REPLAY_TAIL_S = 1.4;
const REPLAY_MAX_S = 14;
const STAGE_REPLAY_TAIL_S = 5;
const STAGE_REPLAY_MAX_S = 18;
/** How close to stand to a machine that is half the size of a car. */
const RIDE_ORBIT = 0.62;
const RIDE_CHASE = 0.74;
/** Likewise for what is nothing but a wheel, which shows its passenger from the front right. */
const ROLLER_ORBIT = 0.72;
const ROLLER_GARAGE_ANGLE = Math.PI * 0.67;
/** Anything longer than this many metres is seen from further back. */
const LONGEST_CAR = 5.4;
const GARAGE_ANGLE = Math.PI * 1.33;
const IDLE_INPUT: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const HOLD_INPUT: DriverInput = { throttle: 0, brake: 1, steer: 0, handbrake: true };
const STOP_INPUT: DriverInput = { throttle: 0, brake: 0.7, steer: 0, handbrake: false };

const copyDamage = (damage: DamageState): DamageState => ({ ...damage, zones: { ...damage.zones } });

export class Game {
  phase: Phase = 'title';
  /** Replaces the keyboard when set. Used by the debug autopilot. */
  driver: (() => DriverInput) | null = null;

  /** Enter on the title screen; the intro owns the way out. */
  onTitleConfirm: (() => void) | null = null;
  onMutedChange: ((muted: boolean) => void) | null = null;
  /** Covers the screen while the scene changes. `placeId`: where the road is that it goes to. Left out on the way to the garage. */
  coverScreen: (swap: () => void | Promise<void>, placeId?: string | null) => Promise<void> = async (swap) => swap();

  readonly renderer: THREE.WebGLRenderer;
  readonly quality: AdaptiveQuality;

  private readonly stage: HTMLElement;
  private readonly scene = new THREE.Scene();
  /** Null draws the plain materials, for comparing cost and pictures. */
  private readonly look: Look | null;
  private readonly marquee = new Marquee(() => this.seen.position);
  /** Kept so the shaders every car shares stay loaded while cars are swapped. */
  private readonly warmCars: VehicleView[] = [];
  private areRidesWarm = false;
  /** The downhill run, which is also where the garage stands. Null until somebody has been there. */
  private highway: Course | null;
  /** The stage or other course visited last, kept for another go. */
  private visited: Course | null = null;
  /** Where the car is now. */
  private course: Course;
  /** Where the next launch goes. */
  private stageId: string | null;
  private slowFor = 0;
  /** How fast time runs, for the scenery to keep up with the car in slow motion. */
  private pace = 1;
  /** Seconds the scenery has been through since the last reset. */
  private sceneryS = 0;
  /** What the weather did during the run that just ended, and how long it had been going when the clock started. */
  private pastWeather: { lead: number; history: readonly number[] } | null = null;
  private readonly rig: CameraRig;
  private readonly input: KeyboardInput;
  private readonly audio: GameAudio;
  private readonly save = new SaveData();
  private readonly ui: GameUi;
  private readonly handheld: Handheld | null;
  private readonly onProgress: GameSetup['onProgress'] | null;
  private readonly resizeObserver: ResizeObserver;

  private view: VehicleView | null = null;
  private fitted: ResolvedVehicle;
  /** What is driven, or stands in the garage. */
  config: VehicleConfig;
  private lastFrameMs = 0;
  /** The run stands still, and so does the computer: nothing is worked out or drawn. */
  private isPaused = false;
  private isDisposed = false;
  /** Seconds until a run that stood still moves again. */
  private resumeIn = 0;
  private countdown = 0;
  private countdownShown = 0;
  private endingFor = 0;
  /** The damage that counts, once a good run is over: what it hits while rolling to a stop is free. */
  private banked: DamageState | null = null;
  private restFor = 0;
  /** Seconds since the start, still running while a wreck tumbles. The replay's time base. */
  private clock = 0;
  private cameraMode: CameraMode;
  private readonly stunts = new StuntTracker();
  private readonly score = new RunScore(this.stunts);
  private readonly leaderboard = new Leaderboard();
  /** Somebody other than the player had the wheel, if only for a moment. */
  private isTestRun = false;
  private runs = 0;
  private readonly recorder = new ReplayRecorder();
  private readonly subject = new Subject();
  /** What the cameras look at: the vehicle, or the rider it has thrown. */
  private seen: VehicleState;
  /** When the rider came off, on the run's clock, and where. */
  private thrown: { atS: number; from: Vec3; distanceMeters: number; isDown: boolean } | null = null;
  private replay: ReplayPlayer | null = null;
  private replayCamera: CameraMode = 'trackside';
  private replayCursor = 0;
  private summary: RunSummary | null = null;
  private hasShownRightingHint = false;
  private isRightingHintUp = false;
  private isCovering = false;
  private revFor = 0;
  private readonly spot = new THREE.Vector3();
  private readonly revState = createReplayState();
  private titleShot = -1;
  private titleLeft = 0;
  private titleDriver: Autopilot | null = null;
  private outcome: RunOutcome = 'retired';

  private readonly telemetry: RunTelemetry;
  private readonly hud: HudFrame;

  /**
   * Builds everything in steps, giving the browser a frame between them so the loading screen can
   * keep up. Starts on the title screen, or on a phone in the lobby.
   */
  static async create(stage: HTMLElement, uiRoot: HTMLElement, setup: GameSetup): Promise<Game> {
    const { style = 'film', handheld } = setup;
    const breathe = (fraction: number, label: string) => {
      setup.onProgress?.(fraction, label);
      return glimpse();
    };
    const renderer = createRenderer(stage);
    // Firefox stops everything to show an empty picture for as long as the driver is busy, unless there is none to show.
    renderer.domElement.style.display = 'none';
    // First, so that the graphics driver can build its shaders while the land takes shape.
    const look = style && createLook(renderer, STYLES[style]);
    if (handheld?.startAt) {
      await breathe(0.2, 'Stacking the ramp');
      const first = await createDestination(handheld.startAt, renderer);
      return new Game(stage, uiRoot, renderer, first, look, setup).waitInLobby();
    }
    const highway = await createHighway(renderer, (label, fraction) => breathe(fraction, label));
    const game = new Game(stage, uiRoot, renderer, highway, look, setup);
    if (handheld) return game.waitInLobby();
    // The graphics driver compiles shaders on its own threads while the cars are being built.
    const warming = [game.compileShaders()];
    // The first build of a vehicle is the slow one. These are seen straight away; the others are built as they are picked.
    const first = new Set([game.config.modelId, ...TITLE_SHOTS.map(({ config }) => config.modelId)]);
    for (const [i, modelId] of [...first].entries()) {
      await breathe(0.55 + (i / first.size) * 0.4, `Polishing the ${specOf(modelId).name}`);
      warming.push(game.warmUp(createVehicleView(modelId)));
    }
    // Opening the sound device for the first time takes most of a second. It stays silent until a key press.
    game.audio.start();
    await breathe(0.96, 'Filling in the forms');
    game.nextTitleShot();
    await Promise.all([...warming, game.compileShaders(), game.look?.ready]);
    for (const car of game.warmCars.splice(1)) car.dispose();
    game.start();
    await nextFrame();
    await breathe(1, 'Ready');
    return game;
  }

  /** Builds the machine somebody drove last and nothing more, then sits still. */
  private async waitInLobby(): Promise<Game> {
    this.phase = 'lobby';
    await this.tell(0.5, `Polishing the ${specOf(this.config.modelId).name}`);
    // The slowest things there are, while somebody is still choosing. The sound device stays silent until a tap.
    this.audio.start();
    this.resetRun();
    await this.tell(0.6, FORMS);
    await Promise.all([this.compileShaders(), this.look?.ready]);
    await this.awaitShaders(0.6);
    // Back on the page before anything is framed: the cameras measure it.
    this.renderer.domElement.style.display = '';
    await this.tell(1, 'Ready');
    return this;
  }

  private constructor(stage: HTMLElement, uiRoot: HTMLElement, renderer: THREE.WebGLRenderer, first: Course, look: Look | null, { createUi, style = 'film', handheld, onProgress }: GameSetup) {
    this.stage = stage;
    this.onProgress = onProgress ?? null;
    this.handheld = handheld ?? null;
    this.course = first;
    this.highway = first.id === null ? first : null;
    this.visited = first.id === null ? null : first;
    const { track, physics } = first;
    this.seen = physics.vehicle;
    this.config = this.save.config;
    this.fitted = resolveVehicle(this.config);
    this.stageId = handheld ? handheld.next : this.save.stageId;
    // Nothing on a phone changes the camera back.
    this.cameraMode = handheld ? 'chase' : this.save.camera;

    this.renderer = renderer;
    this.look = look;
    this.scene.add(this.marquee.mesh);
    this.showCourse();

    this.rig = new CameraRig(this.renderer.domElement, track, () =>
      this.phase === 'replay' ? this.replayCursor : this.judge.cursor,
    );
    this.rig.across = handheld?.across ?? null;
    const film = style && STYLES[style];
    this.quality = new AdaptiveQuality(this.renderer, () => this.resize(), handheld && look && film && 'film' in film
      ? { steps: handheld.sparing.length, use: (step) => look.setStyle(step === 0 ? film : { ...film, spare: handheld.sparing[step - 1] }) }
      : null);
    this.audio = new GameAudio(this.save.muted, this.fitted.sound);
    if (this.visited) {
      this.listenTo(this.visited);
      this.followCourse();
    }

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

    this.ui = createUi(uiRoot, {
      onConfigChange: (config) => this.preview(config),
      onLaunch: (config) => this.go(config),
      onStageChange: (id) => {
        this.stageId = id;
        this.save.stageId = id;
      },
      onHeadline: (headline) => this.marquee.show(headline, stage.clientWidth, stage.clientHeight),
      locateOnCar: (spot) => this.locateOnCar(spot),
      onRestart: () => this.launchAgain(),
      onAirbag: () => this.blowAirbag(),
      onFinishRun: () => this.finishRun('retired'),
      onPause: (isPaused) => (isPaused ? this.pause() : this.resume()),
      onTweak: () => this.visitGarage(),
      onToggleMute: (muted) => this.setMuted(muted),
      onCycleCamera: () => this.cycleCamera(),
      onWatchReplay: () => this.watchReplay(),
      onExitReplay: () => this.exitReplay(),
    });
    this.input = new KeyboardInput({
      onRestart: () => {
        if (this.phase !== 'garage' && this.phase !== 'title' && this.phase !== 'lobby') this.launchAgain();
      },
      onConfirm: () => {
        if (this.phase === 'title') this.onTitleConfirm?.();
        else if (this.phase === 'garage') this.launchFromGarage();
        else if (this.phase === 'summary' || this.phase === 'replay') this.launchAgain();
        else if (this.isPaused) this.resume();
      },
      onFinish: () => (this.phase === 'replay' ? this.exitReplay() : this.finishRun('retired')),
      onPause: () => (this.isPaused ? this.resume() : this.pause()),
      onToggleMute: () => this.toggleMuted(),
      onCycleCamera: () => this.cycleCamera(),
      onWatchReplay: () => (this.phase === 'replay' ? this.exitReplay() : this.watchReplay()),
    });

    this.ui.setMuted(this.audio.muted);
    this.ui.setCamera(this.cameraMode);

    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(stage);
    this.resize();
  }

  private start(): void {
    this.rig.drivingLift = TITLE_LIFT;
    this.rig.resize(this.stage.clientWidth, this.stage.clientHeight);
    this.renderer.domElement.style.display = '';
    this.startDrawing();
  }

  /** Start drawing, or go on where it stopped. */
  private startDrawing(): void {
    if (this.isDisposed) return;
    this.lastFrameMs = 0;
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  private async compileShaders(): Promise<void> {
    this.look?.adopt(this.scene);
    await this.renderer.compileAsync(this.scene, this.rig.camera);
  }

  /** Lets a phone show how far it is. A computer is done before anybody could read it. */
  private async tell(fraction: number, label: string): Promise<void> {
    if (!this.handheld) return;
    this.onProgress?.(fraction, label);
    await glimpse();
  }

  /**
   * Firefox builds one shader after the other, and the first picture that needs them stops the page until the last is
   * done. Asking after them one by one takes no longer and leaves the page alive in between.
   */
  private async awaitShaders(from: number): Promise<void> {
    if (!this.handheld) return;
    const gl = this.renderer.getContext();
    const all = [...(this.renderer.info.programs ?? [])];
    for (const [i, { program }] of all.entries()) {
      const began = performance.now();
      gl.getProgramParameter(program as WebGLProgram, gl.LINK_STATUS);
      if (performance.now() - began > 8) await this.tell(from + ((1 - from) * i) / all.length, FORMS);
    }
  }

  private async warmUp(car: VehicleView): Promise<void> {
    this.warmCars.push(car);
    const parts = new THREE.Group().add(car.root, car.effects);
    this.look?.adopt(parts);
    await this.renderer.compileAsync(parts, this.rig.camera, this.scene);
  }

  /** Rides have paint and cloth of their own, and nobody needs them before the garage. Called where a stumble doesn't show. */
  private warmRides(): void {
    if (this.areRidesWarm) return;
    this.areRidesWarm = true;
    void this.warmUp(createVehicleView('moped'));
  }

  // ------------------------------------------------------------ phases

  /** Cut to the next staged crash behind the title screen. */
  private nextTitleShot(): void {
    this.titleShot = (this.titleShot + 1) % TITLE_SHOTS.length;
    if (this.titleShot > 0) this.warmRides();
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

  /** Off to wherever the next run is, with this machine. */
  go(config: VehicleConfig): void {
    this.config = clampConfig(config);
    this.launchFromGarage();
  }

  private launchFromGarage(): void {
    this.unlockAudio();
    if (this.handheld) this.save.stageId = this.stageId;
    this.cover(async () => {
      await this.travel(this.stageId);
      this.launch();
    }, this.stageId);
  }

  /** A second go. With a thumb over the button there is no time for a countdown. */
  private launchAgain(): void {
    this.launch(this.handheld !== null);
  }

  get track(): TrackLayout {
    return this.course.track;
  }

  get physics(): PhysicsEngine {
    return this.course.physics;
  }

  private get trackView(): TrackView {
    return this.course.view;
  }

  private get judge(): RunJudge {
    return this.course.judge;
  }

  /** What the machine has to know about where it is. */
  private dressView(): void {
    if (!this.view) return;
    this.view.isOnSnow = this.isWinter;
    this.view.isWet = (this.course.spec?.sound?.rain ?? 0) > 0;
    this.view.runs = this.runs;
  }

  private get isWinter(): boolean {
    return this.course.spec?.season === 'winter';
  }

  /** Null on the downhill run. */
  get stageRun(): StageRun | null {
    return this.course.stage;
  }

  /** Null anywhere but at a crash test. */
  get crashRun(): CrashRun | null {
    return this.course.crash?.run ?? null;
  }

  /** Go to a stage or another course, building it if need be, or to the first one. Call it with the screen covered. */
  private async travel(id: string | null): Promise<void> {
    if (id === null) return this.climb();
    if (this.visited?.id !== id) {
      await this.climb();
      if (this.visited) disposeCourse(this.visited);
      this.visited = null;
      await this.tell(0.2, 'Stacking the ramp');
      this.visited = await createDestination(id, this.renderer);
      this.listenTo(this.visited);
    }
    this.setCourse(this.visited);
    this.ensureView(this.config);
    await this.compileShaders();
    await this.awaitShaders(0.5);
  }

  /** Up to the start of the mountain, building it if this is the first time. */
  private async climb(): Promise<void> {
    if (this.highway) return this.setCourse(this.highway);
    this.highway = await createHighway(this.renderer, (label, fraction) => this.tell(fraction, label));
    this.setCourse(this.highway);
    this.ensureView(this.config);
    this.warmRides();
    await this.compileShaders();
    await this.awaitShaders(0.5);
  }

  private listenTo({ view }: Course): void {
    view.onLightning = (meters) => {
      if (this.phase !== 'summary') this.audio.thunder(meters);
    };
    view.onSlide = (meters, kind) => this.audio.slide(meters, kind);
    view.onBaa = (at, who) => {
      const seen = new THREE.Vector3().copy(at as THREE.Vector3).applyMatrix4(this.rig.camera.matrixWorldInverse);
      const distance = seen.length();
      this.audio.baa(who, distance, seen.x / Math.max(1, distance));
    };
  }

  private setCourse(course: Course): void {
    if (course === this.course) return;
    this.scene.remove(this.course.view.root);
    this.course = course;
    this.followCourse();
    this.showCourse();
  }

  private followCourse(): void {
    const { track, stage, spec } = this.course;
    this.rig.setCourse(track, stage?.cameras ?? null);
    this.audio.setWeather(spec?.sound ?? null);
    this.dressView();
  }

  private showCourse(): void {
    const { view } = this.course;
    const { root, fog, toSun } = view;
    this.look?.setSun(toSun);
    this.scene.add(root);
    this.scene.environment = this.look && !this.look.usesEnvironment ? null : view.environment;
    this.scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);
  }

  /** Change scenes behind a wipe. Ignores requests that arrive while one is under way. */
  private cover(swap: () => void | Promise<void>, placeId?: string | null): void {
    if (this.isCovering) return;
    this.isCovering = true;
    void this.coverScreen(async () => {
      // A phone has no power to spare for a picture nobody sees.
      if (this.handheld) this.renderer.setAnimationLoop(null);
      try {
        await swap();
      } finally {
        this.isCovering = false;
        if (this.handheld) {
          this.startDrawing();
          this.onVisibility();
        }
      }
    }, placeId);
  }

  /**
   * The slow parts of the garage, while somebody still looks at the opening on a phone: a machine of the other kind,
   * and the first picture, which nobody sees.
   */
  async rehearseGarage(): Promise<void> {
    const isIdle = (): boolean => this.phase === 'lobby' && !this.isCovering && !this.isDisposed;
    if (!isIdle() || !this.highway) return;
    this.warmRides();
    await glimpse();
    if (!isIdle()) return;
    this.orbitGarage();
    this.rig.update(0, this.seen);
    this.trackView.update(0, this.seen.position, 0, this.physics.vehicle);
    this.render();
  }

  /** To the garage from anywhere, building the mountain it stands on if this is the first time. */
  visitGarage(): void {
    this.cover(async () => {
      await this.climb();
      this.enterGarage();
    });
  }

  enterGarage(): void {
    const { highway } = this;
    if (!highway) throw new Error('The garage needs the mountain to stand on: use visitGarage()');
    this.phase = 'garage';
    this.warmRides();
    this.rig.drivingLift = 0;
    this.input.isDriving = false;
    this.audio.silence();
    this.setCourse(highway);
    this.resetRun();
    this.preview(this.config);
    this.ui.showGarage({ ...this.config }, {
      selected: this.stageId,
      records: this.save.stageRecords,
      crashes: this.save.crashRecords,
      board: (placeId) => this.leaderboard.board(placeId),
      downhill: { lengthMeters: highway.track.lengthMeters, ...this.save.bestOverall() },
      courses: Object.fromEntries(COURSES.slice(1).map(({ id, lengthM }) => [id, { lengthMeters: lengthM, ...this.save.bestOverall(id) }])),
    });
    this.orbitGarage();
    this.frameGarage();
  }

  private orbitGarage(): void {
    this.rig.startOrbit({ radius: 9.4 * this.orbitScale, height: 1.7, spin: 0.16, angle: this.garageAngle });
  }

  private get garageAngle(): number {
    return isRoller(this.config.modelId) ? ROLLER_GARAGE_ANGLE : GARAGE_ANGLE;
  }

  private get orbitScale(): number {
    const { modelId } = this.config;
    if (isRoller(modelId)) return ROLLER_ORBIT;
    return isRide(modelId) ? RIDE_ORBIT : Math.max(1, reachOf(specOf(modelId)).length / LONGEST_CAR);
  }

  private locateOnCar([x, y, z]: readonly [number, number, number]): { x: number; y: number } {
    const { halfExtents: h } = this.fitted.spec;
    const at = this.ensureView().root.localToWorld(this.spot.set(x * h.x, y * h.y, z * h.z)).project(this.rig.camera);
    return { x: at.x / 2 + 0.5, y: 0.5 - at.y / 2 };
  }

  /** Centre the car in whatever the form and the car cards leave free. */
  private frameGarage(): void {
    const { left, top, right, bottom, distance = 9.4 * Math.max(1, 0.45 / Math.max(0.2, bottom - top)), height = 1.7 } = this.ui.carArea();
    this.rig.frameOrbit({
      radius: distance * this.orbitScale,
      height,
      behind: reachOf(specOf(this.config.modelId)).middle,
      screenShift: (left + right) / 2 - 0.5,
      screenLift: 0.5 - (top + bottom) / 2,
    });
  }

  private preview(config: VehicleConfig): void {
    const before = this.fitted.base;
    this.config = clampConfig(config);
    this.save.config = this.config;
    this.fitted = resolveVehicle(this.config);
    const { root } = this.ensureView(this.config);
    this.view!.showStatic(this.track.spawn, this.fitted.config);
    if (this.phase === 'garage') {
      // The camera and the lettering follow what is on show, not where the last run left its body.
      const { vehicle } = this.revState;
      const { x, y, z } = root.position;
      Object.assign(vehicle.position, { x, y, z });
      const { x: qx, y: qy, z: qz, w } = root.quaternion;
      Object.assign(vehicle.rotation, { x: qx, y: qy, z: qz, w });
      this.seen = vehicle;
      // Big tires and tall loads need more room too.
      this.frameGarage();
      // Whoever is inside one of these has a face on one side only.
      if (before.modelId !== this.config.modelId && (isRoller(before.modelId) || isRoller(this.config.modelId))) this.rig.frameOrbit({ angle: this.garageAngle });
    }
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

  private pause(): void {
    if (this.isPaused || (this.phase !== 'racing' && this.phase !== 'countdown')) return;
    this.isPaused = true;
    this.input.isDriving = false;
    this.audio.silence();
    this.renderer.setAnimationLoop(null);
    this.ui.setPaused(true);
  }

  /** Counts down first, unless the start is still being counted down anyway. */
  private resume(): void {
    if (!this.isPaused) return;
    this.endPause();
    if (this.phase === 'racing') this.resumeIn = 3 * COUNTDOWN_STEP_S;
  }

  private endPause(): void {
    this.resumeIn = 0;
    if (!this.isPaused) return;
    this.isPaused = false;
    this.input.isDriving = true;
    this.ui.setPaused(false);
    this.startDrawing();
  }

  private countBackIn(dt: number): void {
    const before = Math.ceil(this.resumeIn / COUNTDOWN_STEP_S - 1e-6);
    this.resumeIn -= dt;
    const left = Math.ceil(this.resumeIn / COUNTDOWN_STEP_S - 1e-6);
    if (left === before && this.resumeIn + dt < 3 * COUNTDOWN_STEP_S) return;
    this.ui.flash(left > 0 ? String(left) : 'Go', 600);
    this.audio.beep(left <= 0);
  }

  /** Whoever looks at something else isn't driving. The autopilot is. */
  private readonly onVisibility = (): void => {
    if (document.hidden && !this.driver) this.pause();
  };

  private launch(isAtOnce = false): void {
    this.endPause();
    this.marquee.show(null, 0, 0);
    this.save.config = this.config;
    this.audio.start();
    this.revFor = 0;
    this.crashRun?.restart();
    this.toTheStart(isAtOnce ? 3 : 0);
    this.quality.startRun();
    this.input.isDriving = true;
    this.ui.setCamera(this.cameraMode);
    this.handheld?.thumbs.begin(this.physics.vehicle);
    this.ui.showHud(this.track.zones, this.track.lengthMeters, this.stageRun?.layout, this.crashRun?.progress);
  }

  /** Everything as new, with so many of the three counts already over. */
  private toTheStart(counted: number): void {
    this.resetRun();
    this.phase = 'countdown';
    this.countdown = counted * COUNTDOWN_STEP_S;
    this.countdownShown = 0;
    this.useDrivingCamera(this.cameraMode, this.physics.vehicle);
  }

  private resetRun(given = this.config, start?: RollingStart): void {
    const config = this.crashRun ? { ...given, ...CRASH_CONFIG } : given;
    this.physics.reset(config, start);
    this.physics.drainImpacts();
    this.physics.drainLostParts();
    this.fitted = resolveVehicle(config);
    this.audio.setEngine(this.fitted.sound);
    this.ensureView(config).repair();
    resetCourse(this.course);
    this.slowFor = 0;
    this.pace = 1;
    this.sceneryS = 0;
    this.pastWeather = null;
    this.rig.isSoaring = false;
    if (start) this.judge.cursor = start.distanceMeters;
    this.stunts.reset();
    this.subject.reset();
    this.seen = this.physics.vehicle;
    this.thrown = null;
    // Survival ramps throw cars further down than the mountain's edge does.
    this.stunts.plungeMeters = this.stageRun ? Infinity : PLUNGE_M;
    const isWheel = isRoller(config.modelId);
    this.score.reset({ track: this.track, hasRoof: !isWheel && !isRide(config.modelId), hasRightWayUp: !isWheel }, rollerWatchers(config.modelId));
    this.runs++;
    this.dressView();
    this.isTestRun = false;
    this.recorder.reset();
    this.replay = null;
    this.summary = null;
    this.banked = null;
    this.clock = 0;
    this.hasShownRightingHint = this.isRightingHintUp = false;
    this.ensureView().setCockpitView(false);
    this.telemetry.distanceMeters = 0;
    this.telemetry.isFinished = false;
    this.telemetry.isWrecked = false;
  }

  private finishRun(outcome: RunOutcome): void {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    this.endPause();
    const isUnderWay = this.phase === 'racing';
    this.phase = 'ending';
    this.outcome = outcome;
    this.endingFor = 0;
    this.restFor = 0;
    if (outcome === 'finished' || this.stageRun?.judge.result().hasSurvived) this.banked = copyDamage(this.physics.damage);
    const { crashRun } = this;
    if (crashRun) {
      // Whoever leaves in the middle of a round keeps what it has come to.
      if (isUnderWay && !crashRun.isResting) this.settleRound(crashRun);
      return;
    }
    this.endScore(outcome);
    if (this.stageRun) {
      if (outcome !== 'retired') this.flashResult(this.stageRun);
    } else if (outcome === 'finished') this.ui.flash('Finish', 1800);
    else if (outcome === 'wrecked') this.ui.flash('Totaled', 1800);
    else if (outcome === 'stranded') this.ui.flash('Stranded', 1400);
    else if (outcome === 'overboard') this.ui.flash('Over the edge', 1800);
  }

  /** Getting there is settled here; a crash in full swing goes on scoring until the dust has settled. */
  private endScore(outcome: RunOutcome): void {
    const { vehicle, damage: { totaledPercent } } = this.physics;
    if (this.stageRun) {
      const { judge, layout } = this.stageRun;
      const isDown = judge.phase === 'aftermath' || judge.phase === 'over';
      this.score.end({ jump: judge.result(), isDown, spanMeters: layout.landingMeters - layout.lipMeters, totaledPercent });
      return;
    }
    const { distance: distanceMeters, elapsed: elapsedSeconds } = this.judge;
    const isFinished = outcome === 'finished';
    this.score.end({ course: { isFinished, distanceMeters, lengthMeters: this.track.lengthMeters, elapsedSeconds, totaledPercent }, isBackwards: vehicle.forwardSpeed < -1 });
  }

  /** What one round of a crash test has come to. */
  private settleRound(run: CrashRun): void {
    this.stunts.flush(this.clock, this.physics.damage);
    const { accidents, times, points } = run.settle(this.score.report());
    this.ui.flash(times > 1 && points > 0 ? `${group(accidents)} × ${times} = ${group(points)}` : `${group(points)} points`, ROUND_SHOWN_MS);
  }

  /** Off without anybody having to find the gas: that is not what is being tested here. */
  private catapult(): void {
    this.physics.reset({ ...this.config, ...CRASH_CONFIG }, { distanceMeters: 0, lateral: 0, speedKmh: CATAPULT_KMH });
    this.physics.drainImpacts();
    this.physics.drainLostParts();
    this.audio.inflate();
    this.rig.kick(0.5);
  }

  private blowAirbag(): void {
    const { crash } = this.course;
    if (this.phase !== 'racing' || this.isPaused || !crash || crash.run.isResting) return;
    const { judge, steer } = crash.run;
    if (judge.phase === 'drive') return this.ui.flash('Crash first', 900);
    if (!judge.canBlow) return;
    judge.blow();
    crash.view.inflate(this.seen.position);
    // Somebody who lay still already gets thrown once more.
    if (this.thrown?.isDown) this.thrown = { atS: this.clock, from: { ...this.seen.position }, distanceMeters: this.judge.distance, isDown: false };
    this.physics.airbag(steer);
    this.audio.inflate();
    this.rig.kick(0.7);
    this.slowFor = AIRBAG_SLOW_S;
  }

  /** One frame of a crash test. Returns the outcome once the last round is over. */
  private followCrash(run: CrashRun, dt: number): RunOutcome | null {
    if (run.isResting) {
      if (run.rest(dt)) {
        const wasTest = this.isTestRun;
        run.nextRound();
        this.toTheStart(1);
        this.isTestRun = wasTest;
      }
      return null;
    }
    const { vehicle, damage, movedProps } = this.physics;
    const { judge } = run;
    const { latest, phase } = judge;
    const isOver = judge.update(dt, vehicle, damage, movedProps, this.seen);
    if (judge.latest !== latest && judge.latest !== null) {
      this.course.crash!.view.collect(judge.latest);
      this.audio.collect(judge.times - 1);
    }
    if (phase === 'drive' && judge.phase === 'crash') this.slowFor = Math.max(this.slowFor, CRASH_SLOW_S);
    this.rig.isSoaring = judge.phase === 'crash';
    run.publish();
    if (!isOver) return null;
    this.settleRound(run);
    return run.isDone ? 'wrecked' : null;
  }

  private flashResult({ judge, layout }: StageRun): void {
    const { cleared, isCleanSweep } = judge.result();
    const { count, unit } = layout.stage;
    this.ui.flash(isCleanSweep ? `All ${count} ${unit.many}` : `${cleared} of ${count} ${unit.many}`, 1800);
  }

  private showSummary(): void {
    this.phase = 'summary';
    this.input.isDriving = false;
    this.audio.silence();
    // It has to stay in the picture for as long as the claim is up.
    if (this.outcome === 'finished' || (this.outcome === 'retired' && !this.physics.vehicle.isAirborne)) this.physics.halt();
    const { modelId } = this.config;
    const { crashRun } = this;
    const best = this.save.record(modelId, this.course.spec ? this.course.id : null);
    this.stunts.flush(this.clock, this.physics.damage);
    const score = crashRun ? scoreSession(crashRun.rounds) : this.score.report();
    const { totaledPercent } = this.banked ?? this.physics.damage;
    this.summary = {
      outcome: this.outcome,
      ...(this.course.spec && { courseId: this.course.spec.id }),
      config: { ...this.config },
      telemetry: { ...this.telemetry },
      damage: this.banked ?? copyDamage(this.physics.damage),
      elapsedSeconds: this.judge.elapsed,
      topSpeedKmh: this.judge.topSpeedKmh,
      longestAirSeconds: this.judge.longestAirSeconds,
      upsideDownSeconds: this.judge.upsideDownSeconds,
      peakBrakeHeat01: this.judge.peakBrakeHeat01,
      previousBestMeters: best.bestMeters,
      previousBestTotaled: best.bestTotaled,
      stunts: this.score.moments(),
      stuntPoints: this.stunts.points,
      previousBestStuntPoints: best.bestStuntPoints,
      canReplay: this.pickHighlight() !== null,
      score,
      board: this.leaderboard.offer(this.course.id ?? this.course.spec!.id, {
        points: score.points, modelId, remembered: score.remembered.name, totaledPercent, isTest: this.isTestRun,
      }),
    };
    if (crashRun) {
      const { spec, forms } = crashRun.course.plan;
      this.summary.crash = { report: { spec, formCount: forms.length, rounds: [...crashRun.rounds] }, previousBest: this.save.crashRecords[spec.id] ?? null };
      this.save.submitCrash(spec.id, { points: score.points, modelId });
    } else if (this.stageRun) {
      const report = this.stageRun.judge.result();
      const { id } = report.stage;
      this.summary.stage = { report, previousBest: this.save.stageRecords[id] ?? null };
      this.save.submitStage(id, { points: report.points, cleared: report.cleared, jumpMeters: report.jumpMeters, modelId });
    } else {
      this.save.submit(
        modelId,
        this.telemetry.distanceMeters,
        this.telemetry.totaledPercent,
        this.outcome === 'finished',
        this.stunts.points,
        this.course.id,
      );
    }
    const { moments } = this.trackView;
    this.pastWeather = moments ? { lead: this.sceneryS - this.clock, history: moments.history() } : null;
    this.summary.evidence = this.photographRun(this.summary);
    this.presentSummary(this.summary);
  }

  /** Goes back over the recording for the claim's pictures. Ends with everything as the run left it. */
  private photographRun(summary: RunSummary): RunSummary['evidence'] {
    const view = this.ensureView();
    view.setCockpitView(false);
    // One picture after another, each somewhere else: nobody holds a pose.
    if (this.look) this.look.canPose = false;
    return takeEvidence({
      scene: this.scene,
      renderer: this.renderer,
      draw: (scene, camera) => (this.look ?? this.renderer).render(scene, camera),
      recorder: this.recorder,
      vehicle: this.physics.vehicle,
      damage: this.physics.damage,
      view,
      scenery: this.trackView.root,
      toSun: this.trackView.toSun,
      jump: this.stageRun,
      resetProps: () => this.trackView.resetProps(),
      seek: (runSeconds) => this.seekWeather(runSeconds),
      sink: this.quietSink(view),
    }, summary);
  }

  /** Puts an avalanche and the like where it was at some moment of the last run. */
  private seekWeather(runSeconds: number): void {
    if (this.pastWeather) this.trackView.moments?.seek(runSeconds + this.pastWeather.lead, this.pastWeather.history);
  }

  private presentSummary(summary: RunSummary): void {
    this.ensureView().setCockpitView(false);
    this.ui.showPostRun(summary);
    this.rig.startOrbit({
      ...frameWreck(this.trackView.root, summary, this.seen, this.physics.vehicle, this.trackView.toSun),
      spin: 0,
      sway: 0.28,
      ...this.besideClaim(),
    });
  }

  /** The claim covers part of the screen, so park the wreck in the clear space beside it. */
  private besideClaim(): { screenShift: number; screenLift: number } {
    const { left, top, right, bottom, distance } = this.ui.carArea();
    if (distance === undefined) return { screenShift: 0.28, screenLift: 0 };
    return { screenShift: (left + right) / 2 - 0.5, screenLift: 0.5 - (top + bottom) / 2 };
  }

  // ------------------------------------------------------------ cameras and replay

  private useDrivingCamera(mode: CameraMode, state: VehicleState): void {
    this.ensureView().setCockpitView(mode === 'cockpit');
    this.audio.setInside(mode === 'cockpit' && !isRide(this.config.modelId) && !isRoller(this.config.modelId));
    this.rig.startDriving(mode, state);
  }

  /** Views fixed to the machine are no use once nobody is on it. */
  private leaveSaddle(state: VehicleState, mode: CameraMode): void {
    if (mode === 'cockpit' || mode === 'hood') this.useDrivingCamera('chase', state);
  }

  private cycleCamera(): void {
    if (this.isPaused || this.phase === 'lobby' || this.phase === 'title' || this.phase === 'garage' || this.phase === 'summary') return;
    const isReplay = this.phase === 'replay';
    const current = isReplay ? this.replayCamera : this.cameraMode;
    const next = CAMERA_MODES[(CAMERA_MODES.findIndex((c) => c.mode === current) + 1) % CAMERA_MODES.length]!.mode;
    if (isReplay) this.replayCamera = next;
    else {
      this.cameraMode = next;
      this.save.camera = next;
    }
    this.useDrivingCamera(next, this.seen);
    if (this.seen !== (isReplay ? this.replay!.state.vehicle : this.physics.vehicle)) this.leaveSaddle(this.seen, next);
    this.ui.setCamera(next);
  }

  /** The best stunt of the run, or failing that the hardest hit. */
  private pickHighlight(): { start: number; end: number; label: string } | null {
    if (this.stageRun?.lipS != null) {
      // On a stage the jump is the story, from the last of the ramp until the dust settles.
      const { lipS, touchS, judge, layout } = this.stageRun;
      const start = lipS - REPLAY_LEAD_S;
      const { count, unit } = layout.stage;
      const label = `Cleared ${judge.result().cleared} of ${count} ${unit.many}`;
      return { start, end: Math.min((touchS ?? this.clock) + STAGE_REPLAY_TAIL_S, this.clock, start + STAGE_REPLAY_MAX_S), label };
    }
    const stunt = this.score.highlight(REPLAY_MAX_S - REPLAY_LEAD_S - REPLAY_TAIL_S);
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
    this.subject.reset();
    this.seen = this.subject.follow(0, vehicle);
    this.replayCursor = this.track.locate(vehicle.position).distance;
    this.phase = 'replay';
    this.replayCamera = 'trackside';
    this.useDrivingCamera('trackside', vehicle);
    if (!this.stageRun) this.rig.frameShot(this.focusOf(clip.start, clip.end));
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
    this.seekWeather(this.clock);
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
    const was = this.seen;
    const seen = (this.seen = this.subject.follow(dt * replay.rate, vehicle));
    if (was !== seen) this.leaveSaddle(seen, this.replayCamera);
    this.replayCursor = this.track.locate(seen.position, this.replayCursor).distance;
    view.update(dt * replay.rate, vehicle, damage);
    this.audio.update(vehicle, !damage.isWrecked, damage.totaledPercent / 100);
    this.trackView.update(dt * replay.rate, seen.position, this.replayCursor, vehicle);
    this.seekWeather(replay.time);
    this.rig.update(dt, seen);
    if (replay.isOver) this.exitReplay();
  }

  // ------------------------------------------------------------ frame

  private frame(now: number): void {
    const frameMs = this.lastFrameMs === 0 ? 16 : now - this.lastFrameMs;
    this.lastFrameMs = now;
    if (this.phase === 'racing' && this.resumeIn <= 0) this.quality.sample(frameMs);
    const dt = Math.min(frameMs / 1000, 0.1);

    if (this.phase === 'replay') this.playReplay(dt);
    else if (this.resumeIn > 0) this.countBackIn(dt);
    else {
      if (this.phase === 'title') this.playTitle(dt);
      else if (this.phase === 'garage') this.playRev(dt);
      else this.simulate(dt);
      this.sceneryS += dt * this.pace;
      this.trackView.update(dt * this.pace, this.seen.position, this.judge.cursor, this.physics.vehicle);
      this.rig.update(dt, this.seen);
    }
    // Whoever stops halfway still has to see what is coming, or who is staring.
    if (this.look) {
      this.look.canPose = this.phase === 'garage' || this.phase === 'ending' || this.phase === 'summary';
      this.look.sitter = this.seen === this.physics.vehicle ? null : this.seen.position;
    }
    this.render();
  }

  private render(): void {
    (this.look ?? this.renderer).render(this.scene, this.rig.camera);
  }

  private simulate(frameDt: number): void {
    // A short slow-motion beat sells the final hit.
    const slowed = !this.stageRun && !this.crashRun && this.phase === 'ending' && this.outcome === 'wrecked' && this.endingFor < WRECK_SLOW_MOTION_S;
    this.slowFor = Math.max(0, this.slowFor - frameDt);
    this.pace = slowed ? 0.35 : this.slowFor > 0 ? TOUCHDOWN_RATE : 1;
    const dt = frameDt * this.pace;

    this.physics.step(dt, this.chooseInput(frameDt));

    const { vehicle, damage } = this.physics;
    const view = this.ensureView();
    const isRecording = this.phase === 'racing' || this.phase === 'ending';
    if (isRecording) this.clock += dt;
    this.watchRider(dt, vehicle);
    for (const hit of this.physics.drainImpacts()) {
      view.applyImpact(hit);
      if (isRecording) {
        this.recorder.recordImpact(this.clock, hit);
        this.stunts.onImpact(hit, this.clock, this.judge.distance);
        this.score.onImpact(hit);
        if (this.phase === 'racing') {
          this.stageRun?.judge.onImpact(hit);
          this.crashRun?.judge.onImpact(hit);
        }
      }
      this.audio.impact(hit);
      if (hit.kind !== 'scrape') this.rig.kick(hit.severity);
    }
    for (const part of this.physics.drainLostParts()) {
      if (isRecording) {
        this.recorder.recordLostPart(this.clock, part);
        this.score.onLostPart(part);
      }
      this.losePart(view, part);
    }
    this.trackView.syncProps(this.physics.movedProps);
    view.update(dt, vehicle, damage);
    const isOver = this.phase === 'summary';
    this.audio.update(vehicle, !damage.isWrecked && !isOver, isOver ? null : damage.totaledPercent / 100);
    if (this.phase === 'summary') return;
    if (isRecording) {
      this.recorder.record(this.clock, vehicle, damage, this.physics.movedProps);
      this.stunts.update(dt, vehicle, damage, this.clock, this.judge.distance);
      this.score.update(dt, this.clock, { vehicle, damage, movedProps: this.physics.movedProps, seen: this.seen, distanceMeters: this.judge.distance });
      if (this.driver) this.isTestRun = true;
    }

    if (this.phase === 'racing') {
      const longestAir = this.judge.longestAirSeconds;
      let outcome = this.judge.update(dt, vehicle, damage, this.seen);
      if (this.stageRun) {
        // A car parked on a container has no wheel on the ground, but it is not flying.
        if (this.stageRun.touchS !== null) this.judge.longestAirSeconds = longestAir;
        outcome = this.followStage(this.stageRun, dt);
      } else if (this.crashRun) outcome = this.followCrash(this.crashRun, dt);
      else if (this.score.isGoingNowhere) outcome ??= 'stranded';
      this.telemetry.isFinished = outcome === 'finished';
      if (this.judge.flippedFor > 0.6 && !this.hasShownRightingHint && !this.crashRun) {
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
    this.judge.follow(this.seen);
    this.updateTelemetry();
    if (this.phase === 'ending') {
      this.endingFor += frameDt;
      const { linearVelocity: v, angularVelocity: w } = this.seen;
      const isStill = Math.hypot(v.x, v.y, v.z) < 1.2 && Math.hypot(w.x, w.y, w.z) < 0.4;
      this.restFor = isStill ? this.restFor + frameDt : 0;
      const isTumbling = this.outcome === 'wrecked' || this.outcome === 'overboard';
      const isDone = isTumbling && !this.crashRun && this.endingFor > WRECK_MIN_S && this.restFor > WRECK_REST_S;
      const longest = this.outcome === 'retired' ? 0 : this.stageRun ? STAGE_ENDING_S : this.crashRun ? CRASH_ENDING_S : ENDING_S[this.outcome];
      // Whoever got there and never lifted runs out of land before the claim is up.
      const isAtTheSea = this.stageRun !== null && this.outcome === 'finished' && this.judge.cursor > this.track.zones.at(-1)!.endM - LAND_END_M;
      if (isDone || isAtTheSea || this.endingFor >= longest) this.showSummary();
    }
  }

  /** Hands the camera over when somebody comes off, and measures how far they got. */
  private watchRider(dt: number, vehicle: VehicleState): void {
    this.seen = this.subject.follow(dt, vehicle);
    if (!vehicle.rider?.isThrown) return;
    const { position } = this.seen;
    if (!this.thrown) {
      this.thrown = { atS: this.clock, from: { ...position }, distanceMeters: this.judge.distance, isDown: false };
      this.slowFor = THROW_SLOW_S;
      this.leaveSaddle(this.seen, this.cameraMode);
      // Whoever is still falling once the claim is up has missed their moment.
      if (this.phase !== 'summary') this.ui.flash(isRoller(this.config.modelId) ? 'Evicted' : 'Unseated', 1400);
    }
    if (this.thrown.isDown || !vehicle.rider.isSettled) return;
    this.thrown.isDown = true;
    const { atS, from, distanceMeters } = this.thrown;
    const meters = Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z);
    this.stunts.onRiderDown(atS, this.clock, meters, distanceMeters);
  }

  /** One frame of an attempt. Returns the outcome once it is over. */
  private followStage(run: StageRun, dt: number): RunOutcome | null {
    const { vehicle, damage, movedProps } = this.physics;
    const { judge, layout, progress } = run;
    const isOver = judge.update(dt, vehicle, damage, movedProps);
    if (run.lipS === null && judge.cursor >= layout.lipMeters) run.lipS = this.clock;
    if (run.touchS === null && judge.phase !== 'in_run' && judge.phase !== 'flight') {
      run.touchS = this.clock;
      this.slowFor = TOUCHDOWN_SLOW_S;
    }
    this.rig.isSoaring = judge.phase === 'flight';
    progress.phase = judge.phase;
    progress.toLipMeters = layout.lipMeters - judge.cursor;
    progress.cleared = judge.cleared;
    progress.jumpMeters = judge.jumpMeters;
    if (!isOver) return null;
    if (layout.isOutOfBounds(this.seen.position, this.judge.cursor)) return 'overboard';
    if (judge.hasSurvived) return 'finished';
    if (damage.isWrecked) return 'wrecked';
    return vehicle.rider?.isThrown ? 'thrown' : 'stranded';
  }

  private chooseInput(dt: number): DriverInput {
    switch (this.phase) {
      case 'countdown': {
        this.countdown += dt;
        const step = Math.floor(this.countdown / COUNTDOWN_STEP_S) + 1;
        if (step !== this.countdownShown) {
          this.countdownShown = step;
          const { round = 1, rounds } = this.crashRun?.progress ?? {};
          // By the second round everybody knows how to count.
          if (round === 1 || step > 3) this.ui.flash(step <= 3 ? String(4 - step) : 'Go', step <= 3 ? 600 : 800);
          else if (step === 2) this.ui.flash(`Round ${round} of ${rounds}`, 2 * COUNTDOWN_STEP_S * 1000);
          this.audio.beep(step > 3);
          if (step > 3) {
            this.phase = 'racing';
            if (this.crashRun) this.catapult();
          }
        }
        return HOLD_INPUT;
      }
      case 'racing': {
        const asked = this.askDriver(dt);
        const { crashRun } = this;
        if (!crashRun) return asked;
        const input = crashRun.drive(this.physics.vehicle, asked);
        if (crashRun.isAskedForAirbag(asked)) this.blowAirbag();
        return input;
      }
      case 'ending':
        return this.outcome === 'finished' || this.outcome === 'retired' ? STOP_INPUT : IDLE_INPUT;
      case 'summary':
        // Stopped already, and the brake alone would be reverse.
        return this.outcome === 'finished' || this.outcome === 'retired' ? HOLD_INPUT : IDLE_INPUT;
      default:
        return IDLE_INPUT;
    }
  }

  private askDriver(dt: number): DriverInput {
    if (this.driver) return this.driver();
    if (!this.handheld || this.input.isHeld) return this.input.read();
    return this.handheld.thumbs.read(dt, this.physics.vehicle, this.stageRun?.judge.phase ?? null);
  }

  private updateTelemetry(): void {
    const { vehicle } = this.physics;
    const damage = this.banked ?? this.physics.damage;
    const { judge, telemetry: t, hud } = this;
    t.speedKmh = vehicle.speedKmh;
    t.gear = vehicle.roller ? null : vehicle.gear;
    t.distanceMeters = judge.distance;
    t.trackLengthMeters = this.track.lengthMeters;
    t.currentZone = this.track.zoneAt(judge.cursor).name;
    t.totaledPercent = damage.totaledPercent;
    t.isWrecked = damage.isWrecked;

    Object.assign(hud, t);
    hud.rpm01 = vehicle.rpm01;
    hud.elapsedSeconds = judge.elapsed;
    hud.isAirborne = vehicle.isAirborne && !vehicle.rider?.isThrown;
    hud.airTimeSeconds = vehicle.airTimeSeconds;
    hud.brakeHeat01 = vehicle.brakeHeat01;
    hud.damage = damage;
    const crash = this.crashRun?.progress;
    // Nobody is asked about the gas in a crash test.
    hud.nitrous01 = crash ? undefined : vehicle.nitrous01;
    hud.isBoosting = vehicle.isBoosting;
    hud.liveStunt = this.score.live;
    hud.lastStunt = this.score.last;
    hud.stuntPoints = this.score.points + (crash?.thingPoints ?? 0);
    hud.disasterTimes = this.score.times;
    hud.stage = this.stageRun?.progress;
    hud.crash = crash;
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
    this.dressView();
    this.scene.add(this.view.root, this.view.effects);
    this.rig.mounts = this.view.mounts;
    this.rig.eye = this.view.eye ?? null;
    this.rig.closeness = isRide(modelId) ? RIDE_CHASE : Math.max(1, reachOf(specOf(modelId)).length / LONGEST_CAR);
    Marquee.lift(this.view.root);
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
    this.marquee.resize(w, h);
    if (this.phase === 'garage') this.frameGarage();
    else if (this.phase === 'summary') this.rig.frameOrbit(this.besideClaim());
    // A new size wipes the picture.
    if (this.isPaused) this.render();
  }

  dispose(): void {
    this.isDisposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.input.dispose();
    this.rig.dispose();
    this.audio.dispose();
    this.ui.dispose();
    this.view?.dispose();
    for (const car of this.warmCars) car.dispose();
    this.look?.dispose();
    this.marquee.dispose();
    if (this.highway) disposeCourse(this.highway);
    if (this.visited) disposeCourse(this.visited);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** A moment for the page to show something. While Firefox builds shaders it has no frames to give: then it goes on without. */
function glimpse(): Promise<void> {
  return Promise.race([nextFrame(), new Promise<void>((resolve) => setTimeout(resolve, 50))]);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
