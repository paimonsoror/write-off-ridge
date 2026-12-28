import type { DriverInput, StagePhase, VehicleState } from '../shared/contract.ts';

/** Another way to drive than with keys. */
export interface InputSource {
  /** A run is about to start, in this vehicle. */
  begin(vehicle: VehicleState): void;
  /** Asked once a frame while a run is on. `phase`: how far along a jump is, or null on the way down. */
  read(dtSeconds: number, vehicle: VehicleState, phase: StagePhase | null): DriverInput;
}

export interface InputActions {
  onRestart(): void;
  onConfirm(): void;
  onFinish(): void;
  onPause(): void;
  onToggleMute(): void;
  onCycleCamera(): void;
  onWatchReplay(): void;
}

const DRIVING_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'KeyF',
]);

/** Down and up again between two frames still counts, as long as the next frame isn't later than this. */
const TAP_MS = 250;

/** All keyboard handling lives here; the UI only shows hints. */
export class KeyboardInput {
  private readonly held = new Set<string>();
  private readonly input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitrous: false };
  private readonly abort = new AbortController();
  /** When Space went down, until somebody has read it. */
  private tappedAt = -Infinity;
  /** While true, driving keys are swallowed so the page and sliders don't react to them. */
  isDriving = false;

  constructor(actions: InputActions) {
    const { signal } = this.abort;
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // A name being typed is not for the car.
        if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
        if (DRIVING_KEYS.has(e.code)) {
          this.held.add(e.code);
          if (e.code === 'Space' && !e.repeat) this.tappedAt = performance.now();
          if (this.isDriving) e.preventDefault();
          return;
        }
        if (e.repeat) return;
        switch (e.code) {
          case 'KeyR':
            actions.onRestart();
            break;
          case 'KeyM':
            actions.onToggleMute();
            break;
          case 'KeyC':
            actions.onCycleCamera();
            break;
          case 'KeyP':
            actions.onPause();
            break;
          case 'KeyV':
            actions.onWatchReplay();
            break;
          case 'Escape':
            actions.onFinish();
            break;
          case 'Enter':
          case 'NumpadEnter':
            // A focused button already turns Enter into a click. On a choice that is made that does nothing, so go on.
            if (e.target instanceof HTMLButtonElement && e.target.getAttribute('aria-checked') !== 'true') return;
            e.preventDefault();
            actions.onConfirm();
            break;
        }
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.held.delete(e.code), { signal });
    window.addEventListener('blur', () => { this.held.clear(); this.tappedAt = -Infinity; }, { signal });
  }

  /** Whether any driving key is down. */
  get isHeld(): boolean {
    return this.held.size > 0;
  }

  read(): DriverInput {
    const on = (a: string, b: string) => this.held.has(a) || this.held.has(b);
    this.input.throttle = on('KeyW', 'ArrowUp') ? 1 : 0;
    this.input.brake = on('KeyS', 'ArrowDown') ? 1 : 0;
    this.input.steer = (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0);
    this.input.handbrake = this.held.has('Space') || performance.now() - this.tappedAt < TAP_MS;
    this.tappedAt = -Infinity;
    // Not Shift: tapping it repeatedly pops up the Windows Sticky Keys dialog mid-run.
    this.input.nitrous = this.held.has('KeyF');
    return this.input;
  }

  dispose(): void {
    this.abort.abort();
    this.held.clear();
  }
}
