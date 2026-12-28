import { driveToCrash } from '../crash/index.ts';
import { createRollerAutopilot } from '../physics/rollers/autopilot.ts';
import type { RollerState } from '../physics/rollers/index.ts';
import { isRoller } from '../shared/vehicle-catalog.ts';
import { flatOut } from '../stages/index.ts';
import { createAutopilot } from './autopilot.ts';
import type { Game } from './game.ts';

/** Lets the test driver take the wheel, wherever the game goes. */
export function letTestDriverDrive(game: Game): void {
  // Every course needs a line of its own.
  let { track } = game;
  let pilot = createAutopilot(track);
  let roller: { id: string; drive: ReturnType<typeof createRollerAutopilot>['drive'] } | null = null;
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  game.driver = () => {
    const { vehicle } = game.physics;
    if (game.stageRun) return flatOut(vehicle, game.stageRun.judge, input);
    const { crashRun } = game;
    if (crashRun) return driveToCrash(vehicle, crashRun.course, crashRun.judge, crashRun.rounds.length, input);
    if (track !== game.track) {
      pilot = createAutopilot((track = game.track));
      roller = null;
    }
    const { modelId } = game.config;
    if (!isRoller(modelId)) return pilot.drive(vehicle);
    if (roller?.id !== modelId) roller = { id: modelId, drive: createRollerAutopilot(track, modelId).drive };
    return roller.drive(vehicle as RollerState);
  };
}
