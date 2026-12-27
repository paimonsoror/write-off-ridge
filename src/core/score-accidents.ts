/** One way for things to go wrong. Machines with ways of their own bring their own list. */
export interface AccidentSpec {
  /** Stable, for the leaderboard: "tumble_dryer". */
  id: string;
  name: string;
  /** What happened, in one short line. `n` is how much of it there was: turns, metres, km/h or things. */
  why(n: number): string;
  /** For just managing it. */
  points: number;
  /** The least of `n` that counts. */
  from?: number;
  /** For each of `n` beyond that. */
  per?: number;
  /** Never more than this. */
  most?: number;
  /** Nothing went wrong: counts as a trick, for itself, and never as part of a disaster. */
  isTrick?: boolean;
}

export const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** What every machine can do to itself. The numbers come from scripts/score-balance.ts. */
export const ACCIDENTS = {
  // Turning over.
  roly_poly: { id: 'roly_poly', name: 'Roly-poly', why: () => 'Went right over. It wanted to see its own wheels.', points: 100 },
  tumble_dryer: { id: 'tumble_dryer', name: 'Tumble dryer', why: (n) => `Round and round ${times(n)} without stopping. Do not iron.`, points: 200, from: 3, per: 40, most: 400 },
  cartwheel: { id: 'cartwheel', name: 'Cartwheel', why: (n) => `End over end ${times(n)}. The landing needs work.`, points: 200, from: 1, per: 100, most: 400 },
  merry_go_round: { id: 'merry_go_round', name: 'Merry-go-round', why: (n) => `Spun round ${times(n)}. Please stay seated until the ride stops.`, points: 150, from: 1, per: 100, most: 400 },
  penguin: { id: 'penguin', name: 'Penguin slide', why: (n) => `Slid ${n} m on its roof. Penguins do this on purpose.`, points: 100, from: 20, per: 3, most: 300 },
  turtle: { id: 'turtle', name: 'Turtle', why: () => 'On its back with its wheels in the air. Somebody turn it over, please.', points: 100 },
  nothing_to_see: { id: 'nothing_to_see', name: 'Nothing to see here', why: () => 'Went right over and just drove on. Act normal.', points: 300 },
  // Coming down.
  lawn_dart: { id: 'lawn_dart', name: 'Lawn dart', why: (n) => `Nose first from ${n} m up. It lives there now.`, points: 300, from: 5, per: 6, most: 500 },
  pancake: { id: 'pancake', name: 'Pancake', why: (n) => `Came down flat from ${n} m up. Syrup not included.`, points: 200, from: 6, per: 6, most: 350 },
  skipping_stone: { id: 'skipping_stone', name: 'Skipping stone', why: (n) => `Hit the ground and bounced off again ${times(n)}. Any pebble would be proud.`, points: 150, from: 5, per: 30, most: 300 },
  air_mail: { id: 'air_mail', name: 'Air mail', why: (n) => `Over the edge${n >= 5 ? ` and ${n} m down` : ''}. Delivery takes three to five days.`, points: 200, from: 2, per: 3, most: 450 },
  top_shelf: { id: 'top_shelf', name: 'Top shelf', why: () => 'Parked on top of something. Nobody can reach it up there.', points: 400 },
  // Running into things.
  pinball: { id: 'pinball', name: 'Pinball', why: (n) => `Hit ${n} different things in one go. Extra ball!`, points: 250, from: 3, per: 50, most: 500 },
  strike: { id: 'strike', name: 'Strike!', why: (n) => `Knocked ${n} things about in one go. Bowling shoes go back to the counter.`, points: 200, from: 5, per: 15, most: 500 },
  woolly_bumper: { id: 'woolly_bumper', name: 'Woolly bumper', why: (n) => `${n === 1 ? 'A sheep' : `${n} sheep`} came along for the ride. All fine, and fluffier than before.`, points: 150, from: 1, per: 50, most: 500 },
  full_stop: { id: 'full_stop', name: 'Full stop', why: (n) => `Lost ${n} km/h in one go. The other thing won.`, points: 100, from: 55, per: 1.5, most: 300 },
  reverse_parking: { id: 'reverse_parking', name: 'Reverse parking', why: (n) => `Backed into it at ${n} km/h. Nobody checked the mirrors.`, points: 200, from: 35, per: 1.5, most: 350 },
  // Falling apart.
  convertible: { id: 'convertible', name: 'Convertible', why: () => 'The roof is down. It was never meant to go down.', points: 250 },
  wheel_of_fortune: { id: 'wheel_of_fortune', name: 'Wheel of fortune', why: () => 'A wheel has left to see the world. It promised to write.', points: 100 },
  yard_sale: { id: 'yard_sale', name: 'Yard sale', why: (n) => `${n} parts all over the road. Everything must go!`, points: 250, from: 3, per: 75, most: 500 },
  party_popper: { id: 'party_popper', name: 'Party popper', why: () => 'The nitrous bottle went off. Happy new year!', points: 300 },
  rubber_duck: { id: 'rubber_duck', name: 'Rubber duck', why: () => 'It floats! Nobody was more surprised than the driver.', points: 250 },
  write_off: { id: 'write_off', name: 'Write-off', why: () => '100% totaled. There is a form for that.', points: 200 },
  // Parting company.
  pocket_knife: { id: 'pocket_knife', name: 'Pocket knife', why: (n) => `Truck and trailer folded up at ${n} km/h. Easier to carry now.`, points: 200, from: 0, per: 1.5, most: 350 },
  separate_ways: { id: 'separate_ways', name: 'Separate ways', why: (n) => `The trailer went on for ${n} m alone. It needed some space.`, points: 150, from: 15, per: 1.5, most: 350 },
  cannonball: { id: 'cannonball', name: 'Human cannonball', why: (n) => `The rider went on for ${n} m alone. Nobody had bought a ticket.`, points: 200, from: 3, per: 10, most: 800 },
  room_for_one_more: { id: 'room_for_one_more', name: 'Room for one more', why: () => 'The rider came down on top of something. Budge up!', points: 500 },
  // At the line.
  return_to_sender: { id: 'return_to_sender', name: 'Return to sender', why: () => 'Backwards through the finish. It still counts.', points: 600 },
} as const satisfies Readonly<Record<string, AccidentSpec>>;

export type AccidentId = keyof typeof ACCIDENTS;
