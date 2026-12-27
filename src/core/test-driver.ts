import { flatOut } from '../stages/index.ts';
import { createAutopilot } from './autopilot.ts';
import type { Game } from './game.ts';

/** Lets the test driver take the wheel, wherever the game goes. */
export function letTestDriverDrive(game: Game): void {
  // Every course needs a line of its own.
  let { track } = game;
  let pilot = createAutopilot(track);
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  game.driver = () => {
    const { vehicle } = game.physics;
    if (game.stageRun) return flatOut(vehicle, game.stageRun.judge, input);
    if (track !== game.track) pilot = createAutopilot((track = game.track));
    return pilot.drive(vehicle);
  };
}
