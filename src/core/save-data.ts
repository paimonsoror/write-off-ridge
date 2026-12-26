import { CAMERA_MODES, clampConfig, type CameraMode, type StageRecord, type VehicleConfig, type VehicleModelId } from '../shared/contract.ts';
import { sanitizeMods } from '../mods/index.ts';
import { VEHICLE_CATALOG, VEHICLE_ORDER, stockConfig } from '../shared/vehicle-catalog.ts';
import { STAGES } from '../stages/plans.ts';

const KEY = 'write-off-ridge:v1';

export interface CarRecord {
  bestMeters: number | null;
  /** Lowest totaled % across finished runs. */
  bestTotaled: number | null;
  bestStuntPoints: number | null;
}

interface SaveShape {
  config: VehicleConfig;
  muted: boolean;
  camera: CameraMode;
  records: Partial<Record<VehicleModelId, CarRecord>>;
  /** Where the last launch went: a survival stage, or null for the downhill run. */
  stageId: string | null;
  stageRecords: Partial<Record<string, StageRecord>>;
}

/** Best results and last setup. Falls back to memory when storage is blocked or corrupt. */
export class SaveData {
  private data: SaveShape = { config: stockConfig('86_coupe'), muted: false, camera: 'chase', records: {}, stageId: null, stageRecords: {} };

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SaveShape> | null;
      if (raw?.config && Object.hasOwn(VEHICLE_CATALOG, raw.config.modelId)) {
        this.data.config = {
          ...clampConfig({ ...stockConfig(raw.config.modelId), ...raw.config }),
          mods: sanitizeMods(raw.config.mods),
        };
      }
      this.data.muted = raw?.muted === true;
      if (CAMERA_MODES.some((c) => c.mode === raw?.camera)) this.data.camera = raw!.camera!;
      if (raw?.records && typeof raw.records === 'object') this.data.records = raw.records;
      for (const { id, count } of STAGES) {
        if (raw?.stageId === id) this.data.stageId = id;
        const best = raw?.stageRecords?.[id];
        if (!best || !Object.hasOwn(VEHICLE_CATALOG, best.modelId)) continue;
        const { points, cleared, jumpMeters, modelId } = best;
        if (![points, cleared, jumpMeters].every((n) => Number.isFinite(n) && n >= 0)) continue;
        this.data.stageRecords[id] = { points, cleared: Math.min(count, cleared), jumpMeters, modelId };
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

  record(modelId: VehicleModelId): CarRecord {
    const saved = this.data.records[modelId];
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return {
      bestMeters: num(saved?.bestMeters),
      bestTotaled: num(saved?.bestTotaled),
      bestStuntPoints: num(saved?.bestStuntPoints),
    };
  }

  /** Best downhill results over all cars. */
  get bestOverall(): { bestMeters: number | null; bestTotaled: number | null } {
    const all = VEHICLE_ORDER.map((id) => this.record(id));
    const pick = (values: (number | null)[], best: (...n: number[]) => number) => {
      const known = values.filter((v) => v !== null);
      return known.length ? best(...known) : null;
    };
    return { bestMeters: pick(all.map((r) => r.bestMeters), Math.max), bestTotaled: pick(all.map((r) => r.bestTotaled), Math.min) };
  }

  submit(modelId: VehicleModelId, meters: number, totaledPercent: number, finished: boolean, stuntPoints: number): void {
    const best = this.record(modelId);
    this.data.records[modelId] = {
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

  private persist(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage unavailable; records last for this session only.
    }
  }
}
