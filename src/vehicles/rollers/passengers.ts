import type { RollerModelId } from '../../shared/roller-catalog.ts';
import type { Palette } from '../rides/skin.ts';
import { Colin } from './colin.ts';
import { Nibbles } from './nibbles.ts';
import type { Passenger } from './passenger.ts';
import { Walt } from './walt.ts';

export function passengerFor(id: RollerModelId, palette: Palette): Passenger {
  return id === 'hamster_wheel' ? new Colin(id, palette) : id === 'hamster_ball' ? new Nibbles(id, palette) : new Walt(id, palette);
}
