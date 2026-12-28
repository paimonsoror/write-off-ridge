import { CAMERA_MODES, type CameraMode, type CrashRecord, type StageRecord, type VehicleConfig, type VehicleModelId } from '../shared/contract.ts';
import { CRASH_TESTS } from '../crash/plan.ts';
import { sanitizeMods } from '../mods/index.ts';
import { LINEUP, clampConfig, isVehicle, stockConfig } from '../shared/vehicle-catalog.ts';
import { STAGES } from '../stages/plans.ts';
import { COURSES } from '../track/courses/index.ts';

const KEY = 'write-off-ridge:v1';

export interface CarRecord {
  bestMeters: number | null;
  /** Lowest totaled % across finished runs. */
  bestTotaled: number | null;
  bestStuntPoints: number | null;
}

type CarRecords = Partial<Record<VehicleModelId, CarRecord>>;

interface SaveShape {
  config: VehicleConfig;
  muted: boolean;
  camera: CameraMode;
  /** On the first downhill course. */
  records: CarRecords;
  /** On the others, by course id. */
  courseRecords: Partial<Record<string, CarRecords>>;
  /** Where the last launch went: a survival stage, a crash test or another course, or null for the first one. */
  stageId: string | null;
  stageRecords: Partial<Record<string, StageRecord>>;
  crashRecords: Partial<Record<string, CrashRecord>>;
}

/** Best results and last setup. Falls back to memory when storage is blocked or corrupt. */
export class SaveData {
  private data: SaveShape = { config: stockConfig('86_coupe'), muted: false, camera: 'chase', records: {}, courseRecords: {}, stageId: null, stageRecords: {}, crashRecords: {} };

  /** Nobody has played here before, or nothing about it could be read. */
  readonly isNew: boolean = true;

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SaveShape> | null;
      this.isNew = !raw?.config;
      if (raw?.config && isVehicle(raw.config.modelId)) {
        this.data.config = {
          ...clampConfig({ ...stockConfig(raw.config.modelId), ...raw.config }),
          mods: sanitizeMods(raw.config.mods),
        };
      }
      this.data.muted = raw?.muted === true;
      if (CAMERA_MODES.some((c) => c.mode === raw?.camera)) this.data.camera = raw!.camera!;
      if (raw?.records && typeof raw.records === 'object') this.data.records = raw.records;
      for (const { id } of COURSES.slice(1)) {
        if (raw?.stageId === id) this.data.stageId = id;
        const cars = raw?.courseRecords?.[id];
        if (cars && typeof cars === 'object') this.data.courseRecords[id] = cars;
      }
      for (const { id, count } of STAGES) {
        if (raw?.stageId === id) this.data.stageId = id;
        const best = raw?.stageRecords?.[id];
        if (!best || !isVehicle(best.modelId)) continue;
        const { points, cleared, jumpMeters, modelId } = best;
        if (![points, cleared, jumpMeters].every((n) => Number.isFinite(n) && n >= 0)) continue;
        this.data.stageRecords[id] = { points, cleared: Math.min(count, cleared), jumpMeters, modelId };
      }
      for (const { id } of CRASH_TESTS) {
        if (raw?.stageId === id) this.data.stageId = id;
        const best = raw?.crashRecords?.[id];
        if (best && isVehicle(best.modelId) && Number.isFinite(best.points) && best.points > 0) this.data.crashRecords[id] = { points: best.points, modelId: best.modelId };
      }
    } catch {
      // Private mode or bad JSON: start fresh.
    }
  }

  get config(): VehicleConfig {
    return { ...this.data.config };
  }

  set config(config: VehicleConfig) {
    this.data.config = { ...config };
    this.persist();
  }

  get muted(): boolean {
    return this.data.muted;
  }

  set muted(muted: boolean) {
    this.data.muted = muted;
    this.persist();
  }

  get camera(): CameraMode {
    return this.data.camera;
  }

  set camera(camera: CameraMode) {
    this.data.camera = camera;
    this.persist();
  }

  private recordsOn(courseId: string | null): CarRecords {
    return courseId === null ? this.data.records : (this.data.courseRecords[courseId] ??= {});
  }

  record(modelId: VehicleModelId, courseId: string | null = null): CarRecord {
    const saved = this.recordsOn(courseId)[modelId];
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return {
      bestMeters: num(saved?.bestMeters),
      bestTotaled: num(saved?.bestTotaled),
      bestStuntPoints: num(saved?.bestStuntPoints),
    };
  }

  /** Best results on a downhill course over everything in the garage. */
  bestOverall(courseId: string | null = null): { bestMeters: number | null; bestTotaled: number | null } {
    const all = LINEUP.map((id) => this.record(id, courseId));
    const pick = (values: (number | null)[], best: (...n: number[]) => number) => {
      const known = values.filter((v) => v !== null);
      return known.length ? best(...known) : null;
    };
    return { bestMeters: pick(all.map((r) => r.bestMeters), Math.max), bestTotaled: pick(all.map((r) => r.bestTotaled), Math.min) };
  }

  submit(modelId: VehicleModelId, meters: number, totaledPercent: number, finished: boolean, stuntPoints: number, courseId: string | null = null): void {
    const best = this.record(modelId, courseId);
    this.recordsOn(courseId)[modelId] = {
      bestMeters: Math.max(best.bestMeters ?? 0, meters),
      bestTotaled: finished ? Math.min(best.bestTotaled ?? 100, totaledPercent) : best.bestTotaled,
      bestStuntPoints: Math.max(best.bestStuntPoints ?? 0, stuntPoints),
    };
    this.persist();
  }

  get stageId(): string | null {
    return this.data.stageId;
  }

  set stageId(id: string | null) {
    this.data.stageId = id;
    this.persist();
  }

  get stageRecords(): Readonly<Partial<Record<string, StageRecord>>> {
    return this.data.stageRecords;
  }

  /** Keeps the attempt if it beats the best so far. */
  submitStage(id: string, attempt: StageRecord): void {
    if (attempt.points <= (this.data.stageRecords[id]?.points ?? 0)) return;
    this.data.stageRecords = { ...this.data.stageRecords, [id]: attempt };
    this.persist();
  }

  get crashRecords(): Readonly<Partial<Record<string, CrashRecord>>> {
    return this.data.crashRecords;
  }

  /** Keeps it if it beats the best so far. */
  submitCrash(id: string, attempt: CrashRecord): void {
    if (attempt.points <= (this.data.crashRecords[id]?.points ?? 0)) return;
    this.data.crashRecords = { ...this.data.crashRecords, [id]: attempt };
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage unavailable; records last for this session only.
    }
  }
}
