import type { CrashProgress, DriverInput, VehicleState } from '../shared/contract.ts';
import { CrashJudge, THING_POINTS, scoreRound } from '../crash/index.ts';
import type { CrashCourse, CrashRound } from '../crash/index.ts';
import type { ScoreReport } from './score.ts';

/** How long everybody gets to look at what they have done before the next round. */
const BREAK_S = 2.6;

/** A crash test under way: a few rounds in one machine. The game does the driving about; what counts is kept here. */
export class CrashRun {
  readonly course: CrashCourse;
  readonly judge: CrashJudge;
  /** The rounds that are over. */
  readonly rounds: CrashRound[] = [];
  /** For the dashboard. */
  readonly progress: CrashProgress;
  /** Which way was being steered last: that is where the airbag throws it. */
  steer = 0;
  private breakFor: number | null = null;
  private wasPressed = false;
  private readonly input: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  constructor(course: CrashCourse) {
    this.course = course;
    this.judge = new CrashJudge(course);
    const { spec, forms } = course.plan;
    this.progress = { phase: 'drive', round: 1, rounds: spec.rounds, times: 1, forms: 0, formCount: forms.length, hasAirbag: true, thingPoints: 0, banked: 0 };
  }

  /** From the first round. */
  restart(): void {
    this.rounds.length = 0;
    this.nextRound();
  }

  nextRound(): void {
    this.judge.reset();
    this.breakFor = null;
    this.wasPressed = false;
    this.steer = 0;
    this.publish();
  }

  get isDone(): boolean {
    return this.rounds.length >= this.course.plan.spec.rounds;
  }

  /** Between two rounds. */
  get isResting(): boolean {
    return this.breakFor !== null;
  }

  /** Returns true when it is time for the next round. */
  rest(dt: number): boolean {
    this.breakFor = (this.breakFor ?? 0) + dt;
    return this.breakFor > BREAK_S;
  }

  /** Takes the steering out of whatever was asked for. The rest is not up to the driver. */
  drive(vehicle: VehicleState, asked: DriverInput): DriverInput {
    this.steer = asked.steer;
    return this.judge.drive(vehicle, this.isResting ? 0 : asked.steer, this.input);
  }

  /** True in the frame somebody asks for the airbag with the key that is the handbrake everywhere else. */
  isAskedForAirbag({ handbrake }: DriverInput): boolean {
    const isNew = handbrake && !this.wasPressed;
    this.wasPressed = handbrake;
    return isNew;
  }

  /** Closes the books on this round. */
  settle(report: ScoreReport): CrashRound {
    const round = scoreRound(report, this.judge);
    this.rounds.push(round);
    this.breakFor = 0;
    this.publish();
    return round;
  }

  publish(): void {
    const { judge, progress: p, rounds } = this;
    p.phase = judge.phase;
    p.round = Math.min(p.rounds, rounds.length + (this.isResting ? 0 : 1));
    p.times = judge.times;
    p.forms = judge.times - 1;
    p.hasAirbag = judge.hasAirbag;
    p.thingPoints = judge.hit.size * THING_POINTS;
    p.banked = rounds.reduce((sum, { points }) => sum + points, 0);
  }
}
