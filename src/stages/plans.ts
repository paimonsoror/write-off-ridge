import type { StageSpec } from '../shared/contract.ts';
import { createRng } from '../track/rng.ts';
import { BUS, CABINET, CARAVAN, CONTAINER } from './prop-shapes.ts';
import { LEAD_IN_M, Profile, inRunProfile } from './profile.ts';
import type { InRunShape, ProfilePoint } from './profile.ts';
import type { Deck, PropPlan, Section, SettingId, SidePoint, Skin, SolidKind, SolidPlan, StagePlan } from './plan-types.ts';

/**
 * The eight stages. Every number here was set from simulated launches (scripts/stage-playtest.ts):
 * change one and run it again.
 */
export const STAGES: readonly StageSpec[] = [
  {
    id: 'forty_cars', name: 'Forty Cars', count: 40, unit: { one: 'car', many: 'cars' },
    brief: 'Long-stay parking. Nobody has asked for their keys back yet.',
  },
  {
    id: 'twenty_containers', name: 'Twenty Containers', count: 20, unit: { one: 'container', many: 'containers' },
    brief: 'Up and over the stack, then stop. The quay is shorter than it looks.',
  },
  {
    id: 'low_tide', name: 'Low Tide', count: 14, unit: { one: 'boat', many: 'boats' },
    brief: 'The sea has gone out. The fleet has not.',
  },
  {
    id: 'fourteen_buses', name: 'Fourteen Buses', count: 14, unit: { one: 'bus', many: 'buses' },
    brief: 'You wait all day, then fourteen come at once. Flat landing, bring springs.',
  },
  {
    id: 'caravan_park', name: 'Happy Valley', count: 24, unit: { one: 'caravan', many: 'caravans' },
    brief: 'A terraced holiday park with sea views and very thin walls.',
  },
  {
    id: 'broken_bridge', name: 'Bridge Closed', count: 9, unit: { one: 'pier', many: 'piers' },
    brief: 'The middle is being repaired. Both ends are fine, if you hit the far one straight.',
  },
  {
    id: 'claims_backlog', name: 'Claims Backlog', count: 10, unit: { one: 'shelf', many: 'shelves' },
    brief: 'Ten quarry shelves of our own paperwork, uphill. We recommend nitrous.',
  },
  {
    id: 'freight_train', name: 'The Slow Freight', count: 20, unit: { one: 'wagon', many: 'wagons' },
    brief: 'Twenty wagons, end to end. It has not moved since Tuesday, so neither can you be late.',
  },
];

const specOf = (id: string): StageSpec => {
  const spec = STAGES.find((stage) => stage.id === id);
  if (!spec) throw new Error(`Unknown stage "${id}"`);
  return spec;
};

function runway(shape: InRunShape, half: number): { inRun: Deck; lip: ProfilePoint } {
  const line = inRunProfile(shape);
  return { inRun: { line, half, railFrom: -LEAD_IN_M, railTo: line.end.s - 1.5, slab: 0 }, lip: line.end };
}

/** Order of the freight train, repeated. */
const TRAIN: readonly SolidKind[] = ['flatbed', 'wagon', 'tanker', 'flatbed', 'tanker', 'wagon', 'wagon'];

/** Room under the in-run's deck for its beams. */
const UNDER_DECK_M = 3.2;

/** Level ground at `floor` for a tower to stand on, dug out where the dip needs it. Ends at the lip. */
function groundUnderTower(inRun: Deck, floor: number): Profile {
  return new Profile(-70, floor, 0).follow(inRun.line.end.s, (s) => Math.min(floor, inRun.line.y(s) - UNDER_DECK_M));
}

/** A hillside the in-run is laid down, falling away from it toward the start so the top still stands clear. */
function hillUnder(inRun: Deck, until: number, clearTop: number): Profile {
  const { line } = inRun;
  const height = (s: number): number => {
    const t = Math.min(1, Math.max(0, 1 - s / (line.end.s * 0.55)));
    return line.y(Math.max(s, -LEAD_IN_M)) - UNDER_DECK_M - clearTop * t * t * (3 - 2 * t);
  };
  return new Profile(-70, height(-70), 0).follow(until, height);
}

/** Two cross-section sides that keep a wayward car in: a verge, then a bank it can ride up. */
function banks(skin: Skin, height = 9, reach = 60): readonly SidePoint[] {
  return [
    { out: 1.5, up: 0.05, skin },
    { out: 9, up: height * 0.28, skin, rough: 0.35 },
    { out: 24, up: height, skin, rough: 0.9 },
    { out: reach, up: height * 1.25, skin, rough: 2.5, isFar: true },
  ];
}

/** Railway cutting: bare earth at the bottom, meadow on top. */
function cutting(height: number): readonly SidePoint[] {
  const [verge, slope, , far] = banks('dirt', height);
  return [verge!, slope!, { out: 24, up: height, skin: 'grass', rough: 0.9 }, { ...far!, skin: 'grass' }];
}

/** Level ground out to an edge, with something else beyond it. */
function apron(near: Skin, reach: number, far: Skin, farUp: number): readonly SidePoint[] {
  return [
    { out: 1.5, up: 0, skin: near },
    { out: 9, up: 0.05, skin: near },
    { out: reach, up: 0.1, skin: near },
    { out: reach + 42, up: farUp, skin: far, rough: 1.2, isFar: true },
  ];
}

/** The side of a quay: a straight drop into the water. */
const QUAYSIDE: readonly SidePoint[] = [
  { out: 1.5, up: 0, skin: 'concrete' },
  { out: 9, up: 0, skin: 'concrete' },
  { out: 15, up: 0, skin: 'concrete' },
  { out: 15.5, up: -9, skin: 'concrete', isFar: true },
];

/** Down to the water on one side, up to the head of the valley on the other. */
const GORGE_SEAWARD: readonly SidePoint[] = [
  { out: 1.5, up: -0.1, skin: 'rock' },
  { out: 9, up: -0.8, skin: 'rock', rough: 0.4 },
  { out: 24, up: -2, skin: 'sand', rough: 0.6 },
  { out: 80, up: -7, skin: 'sand', rough: 1, isFar: true },
];
const GORGE_INLAND: readonly SidePoint[] = [
  { out: 1.5, up: 0.1, skin: 'rock' },
  { out: 9, up: 2, skin: 'rock', rough: 0.6 },
  { out: 24, up: 9, skin: 'rock', rough: 2 },
  { out: 80, up: 38, skin: 'grass', rough: 5, isFar: true },
];

const everywhere = (left: readonly SidePoint[], right: readonly SidePoint[] = left): Section[] => [{ s: 0, left, right }];

const PLANS: Readonly<Record<string, (spec: StageSpec) => StagePlan>> = {
  /** Classic ski jump on a tower: even speed, grassy landing hill. */
  forty_cars(spec) {
    const { inRun, lip } = runway({ platform: 3, browRadius: 45, steepDeg: 34, steepLength: 26, dipRadius: 105, lipDeg: 17, table: 12 }, 4);
    const floor = lip.y - 17;
    const pitch = 2.6;
    const from = lip.s + 20;
    const rng = createRng(40);
    const props: PropPlan[] = Array.from({ length: spec.count }, (_, i) => ({
      kind: 'car', s: from + pitch * (i + 0.5), lateral: rng.range(-0.5, 0.5), lift: 0,
      yaw: (i % 2 ? 1 : -1) * (Math.PI / 2) + rng.range(-0.05, 0.05),
    }));
    const targets = props.map((_, i) => from + pitch * (i + 1) - 0.3);
    const brow = targets[targets.length - 1]! + 9;
    const ground = groundUnderTower(inRun, floor).lineTo(brow).arc(60, -8).line(80).arc(140, -1.5).line(190);
    return {
      spec, setting: 'car_park', inRun, lip, landingDeck: null, ground, stripHalf: 15,
      stripSkin: (s) => (s < brow - 2 ? 'tarmac' : 'grass'),
      sections: [
        { s: brow, left: apron('tarmac', 24, 'grass', 3), right: apron('tarmac', 24, 'grass', 5) },
        { s: brow + 30, left: banks('grass'), right: banks('grass', 11) },
      ], targets, targetsFrom: from, props, solids: [],
      landing: brow, runOut: ground.end.s - 190, end: ground.end.s - 25, seaLevel: ground.end.y - 40,
    };
  },

  /** Steep lip over a mountain of steel, then a short quay with water at the end. */
  twenty_containers(spec) {
    const { inRun, lip } = runway({ platform: 2, browRadius: 40, steepDeg: 35, steepLength: 34, dipRadius: 66, lipDeg: 26, table: 8 }, 4);
    const floor = lip.y - 14;
    const stacks = [1, 2, 3, 4, 5, 5];
    const pitch = 2 * CONTAINER.halfDepth + 0.5;
    const from = lip.s + 78;
    const props: PropPlan[] = [];
    const targets: number[] = [];
    stacks.forEach((count, row) => {
      for (let level = 0; level < count; level++) {
        props.push({ kind: 'container', s: from + pitch * row + CONTAINER.halfDepth, lateral: ((row * 7 + level * 5) % 3 - 1) * 0.22, lift: level * CONTAINER.halfHeight * 2, yaw: Math.PI / 2 });
        targets.push(from + pitch * row + 2 * CONTAINER.halfDepth);
      }
    });
    const landing = targets[targets.length - 1]! + 6;
    const edge = lip.s + 182;
    const ground = groundUnderTower(inRun, floor).lineTo(edge).step(9, 0.4).line(90);
    return {
      spec, setting: 'harbour', inRun, lip, landingDeck: null, ground, stripHalf: 18,
      stripSkin: () => 'concrete',
      sections: everywhere(QUAYSIDE, apron('concrete', 30, 'grass', 5)), targets, targetsFrom: from, props, solids: [],
      landing, runOut: landing + 60, end: edge + 30, seaLevel: floor - 3,
    };
  },

  /** Off a clifftop with no kick at all: a long fall over the fleet to a sand bank. */
  low_tide(spec) {
    const { inRun, lip } = runway({ platform: 5, browRadius: 60, steepDeg: 27, steepLength: 62, dipRadius: 170, lipDeg: 2, table: 14 }, 4);
    const top = lip.y - 37;
    const pitch = 9.9;
    const from = lip.s + 16;
    const props: PropPlan[] = Array.from({ length: spec.count }, (_, i) => ({
      kind: 'boat', s: from + pitch * (i + 0.5), lateral: ((i * 5) % 3 - 1) * 1.6, lift: 0, yaw: Math.PI / 2 + ((i * 7) % 5 - 2) * 0.12,
    }));
    const targets = props.map((_, i) => from + pitch * (i + 1) - 2.4);
    const brow = targets[targets.length - 1]! + 7;
    const ground = hillUnder(inRun, lip.s - 3, 14);
    ground.step(ground.end.y - top, 6);
    ground.lineTo(brow).arc(60, -27).line(44).arc(95, -1.5).line(190);
    return {
      spec, setting: 'beach', inRun, lip, landingDeck: null, ground, stripHalf: 16,
      stripSkin: (s) => (s < lip.s ? 'cliff' : 'sand'),
      sections: [
        { s: lip.s - 3, left: banks('cliff', 3), right: banks('cliff', 7) },
        { s: lip.s + 3, left: banks('sand', 5), right: banks('sand', 8) },
      ], targets, targetsFrom: from, props, solids: [],
      landing: brow, runOut: ground.end.s - 190, end: ground.end.s - 40, seaLevel: ground.end.y - 1,
    };
  },

  /** Down off the top deck of a car park onto hard, level tarmac. */
  fourteen_buses(spec) {
    const { inRun, lip } = runway({ platform: 3, browRadius: 42, steepDeg: 35, steepLength: 32, dipRadius: 80, lipDeg: 31, table: 10 }, 4);
    const floor = lip.y - 52;
    const pitch = 2 * BUS.halfWidth + 7;
    const from = lip.s + 14;
    const props: PropPlan[] = Array.from({ length: spec.count }, (_, i) => ({
      kind: 'bus', s: from + pitch * i + BUS.halfWidth, lateral: ((i * 3) % 4 - 1.5) * 0.3, lift: 0, yaw: (i % 2 ? 1 : -1) * (Math.PI / 2),
    }));
    const targets = props.map((_, i) => from + pitch * i + 2 * BUS.halfWidth);
    const landing = targets[targets.length - 1]! + 5;
    // Room to stop, and then the depot itself.
    const garage = lip.s + 345;
    const ground = groundUnderTower(inRun, floor).lineTo(garage + 60);
    const solids: SolidPlan[] = [{ kind: 'garage', s: garage + 12, lateral: 0, lift: -1, half: { x: 30, y: 6.5, z: 12 }, surface: 'concrete' }];
    return {
      spec, setting: 'depot', inRun, lip, landingDeck: null, ground, stripHalf: 18,
      stripSkin: () => 'tarmac',
      sections: everywhere(apron('tarmac', 26, 'grass', 4), apron('tarmac', 26, 'grass', 7)), targets, targetsFrom: from, props, solids,
      landing, runOut: landing + 110, end: garage + 30, seaLevel: floor - 30,
    };
  },

  /** A hillside cut into steps: caravans on the top ones, more steps to bounce down below. */
  caravan_park(spec) {
    const { inRun, lip } = runway({ platform: 3, browRadius: 42, steepDeg: 32, steepLength: 30, dipRadius: 105, lipDeg: 12, table: 12 }, 4);
    const floor = lip.y - 4;
    const tread = 15;
    const riser = 4.3;
    const rows = 8;
    const from = lip.s + 16;
    const ground = groundUnderTower(inRun, floor).lineTo(from + tread - 1);
    for (let i = 1; i < rows + 4; i++) ground.step(riser, 0.5).line(tread - 0.5);
    ground.arc(50, -16).line(20).arc(100, -1.5).line(190);
    const props: PropPlan[] = [];
    const targets: number[] = [];
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < spec.count / rows; i++) {
        props.push({ kind: 'caravan', s: from + tread * row + 6.5, lateral: (i - 1) * 3.3, lift: 0, yaw: ((row * 5 + i * 3) % 7 - 3) * 0.05 });
        targets.push(from + tread * row + 6.5 + CARAVAN.halfLength);
      }
    }
    const landing = from + tread * rows - 1;
    return {
      spec, setting: 'caravans', inRun, lip, landingDeck: null, ground, stripHalf: 15,
      stripSkin: () => 'grass',
      sections: everywhere(banks('grass')), targets, targetsFrom: from + 3, props, solids: [],
      landing, runOut: ground.end.s - 190, end: ground.end.s - 25, seaLevel: ground.end.y - 25,
    };
  },

  /** Over a gorge onto a deck barely wider than the in-run. */
  broken_bridge(spec) {
    const { inRun, lip } = runway({ platform: 3, browRadius: 45, steepDeg: 33, steepLength: 50, dipRadius: 125, lipDeg: 15, table: 14 }, 4);
    const pitch = 14;
    const from = lip.s + 9;
    const landing = from + pitch * spec.count + 1;
    const deckLine = new Profile(landing, lip.y - 11, -22).line(48).arc(80, -1.5).line(230);
    const floor = lip.y - 52;
    const solids: SolidPlan[] = Array.from({ length: spec.count }, (_, i) => {
      const top = lip.y - 3 - (8 * (i + 0.5)) / spec.count - ((i * 5) % 4) * 0.8;
      return { kind: 'pier', s: from + pitch * (i + 0.5), lateral: 0, lift: -2, half: { x: 3.2, y: (top - floor + 2) / 2, z: 1.3 }, surface: 'concrete' };
    });
    const targets = solids.map((pier) => pier.s + pier.half.z);
    const wall = landing + 38;
    const ground = hillUnder(inRun, lip.s - 24, 16);
    ground.step(ground.end.y - floor, 26).lineTo(wall);
    ground.step(floor - (deckLine.y(wall + 12) - 1.2), 12);
    for (const p of deckLine.points) if (p.s > wall + 13) ground.points.push({ s: p.s, y: p.y - 1.2, slope: p.slope });
    return {
      spec, setting: 'gorge', inRun, lip, ground, stripHalf: 14,
      landingDeck: { line: deckLine, half: 4.5, railFrom: landing + 10, railTo: deckLine.end.s, slab: 1.6 },
      stripSkin: (s) => (s < wall + 12 ? 'cliff' : 'grass'),
      sections: [
        { s: lip.s - 24, left: banks('cliff', 5), right: banks('cliff', 12) },
        { s: lip.s - 4, left: GORGE_SEAWARD, right: GORGE_INLAND },
        { s: wall - 4, left: GORGE_SEAWARD, right: GORGE_INLAND },
        { s: wall + 14, left: banks('grass', 2), right: banks('grass', 10) },
      ], targets, targetsFrom: from, props: [], solids,
      landing, runOut: deckLine.end.s - 190, end: deckLine.end.s - 20, seaLevel: floor - 6,
    };
  },

  /** A short, steep kicker at the foot of a quarry face, landing on top of it. */
  claims_backlog(spec) {
    const { inRun, lip } = runway({ platform: 2, browRadius: 38, steepDeg: 34, steepLength: 26, dipRadius: 62, lipDeg: 36, table: 8 }, 4);
    const floor = lip.y - 4;
    const tread = 10;
    const riser = 5.7;
    const from = lip.s + 34;
    const ground = groundUnderTower(inRun, floor).lineTo(from);
    const props: PropPlan[] = [];
    const targets: number[] = [];
    for (let shelf = 0; shelf < spec.count; shelf++) {
      ground.step(-riser, 0.35).line(tread - 0.35);
      const s = from + tread * (shelf + 0.5);
      for (let i = 0; i < 5; i++) props.push({ kind: 'cabinet', s: s + ((shelf + i) % 2) * 0.3, lateral: (i - 2) * (2 * CABINET.halfWidth + 0.35), lift: 0, yaw: 0 });
      targets.push(from + tread * (shelf + 1) - 1.5);
    }
    const landing = ground.end.s;
    ground.arc(90, -24).line(52).arc(95, -1.5).line(180);
    return {
      spec, setting: 'quarry', inRun, lip, landingDeck: null, ground, stripHalf: 15,
      stripSkin: (s) => (s < from ? 'dirt' : s < landing ? 'rock' : 'dirt'),
      sections: everywhere(banks('rock', 12)), targets, targetsFrom: from, props, solids: [],
      landing, runOut: ground.end.s - 180, end: ground.end.s - 25, seaLevel: floor - 40,
    };
  },

  /** Three hundred metres of rolling stock. */
  freight_train(spec) {
    const { inRun, lip } = runway({ platform: 3, browRadius: 45, steepDeg: 35, steepLength: 40, dipRadius: 120, lipDeg: 19, table: 14 }, 4);
    const floor = lip.y - 11;
    const pitch = 16.6;
    const from = lip.s + 8;
    // Mixed heights, so a car that comes down short doesn't get a road to roll along.
    const solids: SolidPlan[] = Array.from({ length: spec.count }, (_, i) => {
      const kind = TRAIN[i % TRAIN.length]!;
      const top = kind === 'tanker' ? 3.8 : kind === 'wagon' ? 4.2 : 1.3;
      return { kind, s: from + pitch * (i + 0.5), lateral: 0, lift: 0, half: { x: 1.45, y: top / 2, z: pitch / 2 - 0.8 }, surface: 'metal' };
    });
    const targets = solids.map((wagon) => wagon.s + wagon.half.z);
    const brow = targets[targets.length - 1]! + 14;
    const ground = groundUnderTower(inRun, floor).lineTo(brow).arc(70, -31).line(70).arc(110, -1.5).line(230);
    return {
      spec, setting: 'railway', inRun, lip, landingDeck: null, ground, stripHalf: 15,
      stripSkin: (s) => (s < brow ? 'dirt' : 'grass'),
      sections: everywhere(cutting(10), cutting(14)), targets, targetsFrom: from, props: [], solids,
      landing: brow, runOut: ground.end.s - 230, end: ground.end.s - 25, seaLevel: ground.end.y - 40,
    };
  },
};

export function createStagePlan(id: string): StagePlan {
  const spec = specOf(id);
  return PLANS[id]!(spec);
}

export type { SettingId };
