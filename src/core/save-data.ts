import { CAMERA_MODES, clampConfig, type CameraMode, type VehicleConfig, type VehicleModelId } from '../shared/contract.ts';
import { sanitizeMods } from '../mods/index.ts';
import { VEHICLE_CATALOG, stockConfig } from '../shared/vehicle-catalog.ts';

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
}

/** Best results and last setup. Falls back to memory when storage is blocked or corrupt. */
export class SaveData {
  private data: SaveShape = { config: stockConfig('86_coupe'), muted: false, camera: 'chase', records: {} };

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

  submit(modelId: VehicleModelId, meters: number, totaledPercent: number, finished: boolean, stuntPoints: number): void {
    const best = this.record(modelId);
    this.data.records[modelId] = {
      bestMeters: Math.max(best.bestMeters ?? 0, meters),
      bestTotaled: finished ? Math.min(best.bestTotaled ?? 100, totaledPercent) : best.bestTotaled,
      bestStuntPoints: Math.max(best.bestStuntPoints ?? 0, stuntPoints),
    };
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
