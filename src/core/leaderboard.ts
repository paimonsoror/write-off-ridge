import { CRASH_TESTS } from '../crash/plan.ts';
import type { VehicleModelId } from '../shared/contract.ts';
import { isVehicle } from '../shared/vehicle-catalog.ts';
import { STAGES } from '../stages/plans.ts';
import { COURSES } from '../track/courses/index.ts';

const KEY = 'write-off-ridge:leaderboard:v1';
export const NAME_LONGEST = 12;
export const BOARD_SIZE = 10;
const NAMES_KEPT = 8;
const REMEMBERED_LONGEST = 40;
const POINTS_MOST = 999_990;
/** Far more than full boards everywhere come to. Anything bigger isn't ours. */
const RAW_LONGEST = 200_000;
/** Before this there was no game. */
const FIRST_DAY = Date.UTC(2026, 0, 1);

/** A finished run, as far as the board is concerned. */
export interface BoardRun {
  points: number;
  modelId: VehicleModelId;
  /** What it will be remembered for: `ScoreReport.remembered.name`. */
  remembered: string;
  totaledPercent: number;
  /** Driven by the autopilot or a test. Never gets in. */
  isTest: boolean;
}

/** All text in here is just text: put it on the page with `textContent`, never as HTML. */
export interface BoardEntry {
  name: string;
  modelId: VehicleModelId;
  points: number;
  remembered: string;
  totaledPercent: number;
  /** Milliseconds since 1970, or 0 when nobody knows. */
  at: number;
}

/** What the claim needs to put one run on the board of its place. */
export interface BoardOffer {
  /** The place it would take, 1 to 10. Null: don't ask for a name. */
  readonly rank: number | null;
  /** The board as it is now, best first. */
  readonly entries: readonly BoardEntry[];
  /** Names used last, newest first, for one tap instead of typing. */
  readonly names: readonly string[];
  /** False when this browser forgets everything once the page is closed. */
  readonly isKept: boolean;
  suggest(): string;
  /** Returns the rank, or null when there was nothing left of the name. Again with another name: corrects it. */
  enter(name: string): number | null;
  /** Takes the name back and returns it. */
  undo(): string | null;
}

interface Shape {
  boards: Partial<Record<string, BoardEntry[]>>;
  /** Used last, newest first. */
  names: string[];
}

/** What a browser's storage has to be able to do. */
export type BoardStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** For anybody who would rather not type. */
export const SILLY_NAMES: readonly string[] = [
  'Captain Dent', 'Sir Skids', 'Dr. Bumper', 'Baron Bonk', 'Auntie Skid', 'Uncle Brakes', 'Lady Clutch', 'Count Crash', 'Mr. Wobble',
  'Mrs. Boing', 'Nana Nitro', 'Grandpa Zoom', 'Prof. Oof', 'King Kaboom', 'Queen Crunch', 'Major Mishap', 'Miss Judged', 'Rex Cars',
  'Axel Grease', 'Phil Pothole', 'Crash Potato', 'Spin Doctor', 'Dizzy Lizzy', 'Bumpy McBump', 'Soggy Waffle', 'Turbo Pickle',
  'Angry Turnip', 'Loose Screw', 'Oops Again', 'Not My Fault', 'Nobody', 'Mystery Goat', 'Sheep Driver', 'Airbag Andy',
];

const PLACES: ReadonlySet<string> = new Set([...COURSES, ...STAGES, ...CRASH_TESTS].map(({ id }) => id));

/**
 * The ten best runs at every place, on this device only. Falls back to memory when storage is
 * blocked, and to an empty board when what is in there makes no sense.
 */
export class Leaderboard {
  /** False once a browser has refused to keep anything: the boards last until the page is closed. */
  isKept = true;
  private readonly storage: BoardStorage | null;
  private data: Shape = { boards: {}, names: [] };
  /** The last name entered, for taking it back. */
  private latest: { placeId: string; run: BoardRun; entry: BoardEntry; pushedOff: BoardEntry[]; namesBefore: string[] } | null = null;

  constructor(storage: BoardStorage | null = browserStorage()) {
    this.storage = storage;
    this.isKept = storage !== null;
    this.load();
  }

  /** Best first, at most ten. */
  board(placeId: string): readonly BoardEntry[] {
    return this.data.boards[placeId] ?? [];
  }

  /** The names used last, newest first. */
  get names(): readonly string[] {
    return this.data.names;
  }

  /** The place on the board this run would take, 1 to 10, or null when it isn't good enough. Ask for a name only if it is. */
  rankFor(placeId: string, { points, modelId, isTest }: BoardRun): number | null {
    if (isTest || !PLACES.has(placeId) || !isVehicle(modelId) || !(points > 0)) return null;
    // Whoever got there first keeps the place.
    const rank = this.board(placeId).filter((entry) => entry.points >= Math.min(POINTS_MOST, points)).length + 1;
    return rank <= BOARD_SIZE ? rank : null;
  }

  /** Writes a run down under a name. Returns its rank, or null when it didn't get in. The same run again only changes its name. */
  enter(placeId: string, run: BoardRun, rawName: string, at = Date.now()): number | null {
    const name = cleanName(rawName);
    if (!name) return null;
    if (this.latest?.run === run) this.undo();
    // Somebody may have the game open twice.
    this.load();
    const rank = this.rankFor(placeId, run);
    if (rank === null) return null;
    const { points, modelId, remembered, totaledPercent } = run;
    const entry = readEntry({ name, points, modelId, remembered, totaledPercent, at });
    if (!entry) return null;
    const all = [...this.board(placeId), entry].toSorted(byPoints);
    this.latest = { placeId, run, entry, pushedOff: all.slice(BOARD_SIZE), namesBefore: [...this.data.names] };
    this.data.boards[placeId] = all.slice(0, BOARD_SIZE);
    this.data.names = newestFirst(name, this.data.names);
    this.persist();
    return rank;
  }

  /** Can `undo` do anything? */
  get canUndo(): boolean {
    return this.latest !== null;
  }

  /** Takes the last name off its board again, as if it had never been there, and returns it for correcting. */
  undo(): string | null {
    const { latest } = this;
    if (!latest) return null;
    this.latest = null;
    this.load();
    const { placeId, entry, pushedOff, namesBefore } = latest;
    this.data.boards[placeId] = [...this.board(placeId).filter((e) => !isSame(e, entry)), ...pushedOff].toSorted(byPoints).slice(0, BOARD_SIZE);
    this.data.names = namesBefore;
    this.persist();
    return entry.name;
  }

  offer(placeId: string, run: BoardRun): BoardOffer {
    const board = this;
    return {
      rank: this.rankFor(placeId, run),
      get entries() { return board.board(placeId); },
      get names() { return board.names; },
      get isKept() { return board.isKept; },
      suggest: () => board.suggestName(),
      enter: (name) => board.enter(placeId, run, name),
      undo: () => (board.latest?.run === run ? board.undo() : null),
    };
  }

  /** A name nobody here has used yet, as long as there is one. */
  suggestName(random: () => number = Math.random): string {
    const used = new Set([...this.data.names, ...Object.values(this.data.boards).flatMap((entries) => entries!.map((e) => e.name))]);
    const free = SILLY_NAMES.filter((name) => !used.has(name));
    const list = free.length > 0 ? free : SILLY_NAMES;
    return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
  }

  private load(): void {
    // What could not be written is only in memory.
    if (!this.storage || !this.isKept) return;
    try {
      const raw = this.storage.getItem(KEY);
      this.data = raw !== null && raw.length <= RAW_LONGEST ? readShape(JSON.parse(raw)) : { boards: {}, names: [] };
    } catch {
      this.data = { boards: {}, names: [] };
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
      this.isKept = true;
    } catch {
      this.isKept = false;
    }
  }
}

/** Even asking for it can throw, in a private window or with cookies turned off. */
function browserStorage(): BoardStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const byPoints = (a: BoardEntry, b: BoardEntry): number => b.points - a.points || a.at - b.at;
const isSame = (a: BoardEntry, b: BoardEntry): boolean => a.at === b.at && a.name === b.name && a.points === b.points && a.modelId === b.modelId;

function newestFirst(name: string, names: readonly string[]): string[] {
  const same = name.toLocaleLowerCase();
  return [name, ...names.filter((n) => n.toLocaleLowerCase() !== same)].slice(0, NAMES_KEPT);
}

/** A name fit for the board, or null when there is nothing left of it. Any language, and hearts and rockets too. */
export function cleanName(raw: unknown): string | null {
  return cleanText(raw, NAME_LONGEST);
}

function cleanText(raw: unknown, longest: number): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw
    .slice(0, 400)
    .normalize('NFC')
    // Controls, halves of characters, and marks that turn the line around. The joiner inside an emoji may stay.
    .replace(/[\p{Cc}\p{Cs}\p{Co}\p{Cn}\u2028\u2029]/gu, ' ')
    .replace(/(?!\u200d)\p{Cf}/gu, '')
    // Two accents on a letter are plenty.
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  // Counted the way people count, so that a flag is one.
  const letters = typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment) : Array.from(text);
  const short = letters.slice(0, longest).join('').trim();
  return /[^\s\u200d\p{M}]/u.test(short) ? short : null;
}

function readShape(raw: unknown): Shape {
  const shape: Shape = { boards: {}, names: [] };
  if (!isObject(raw)) return shape;
  const { boards, names } = raw;
  if (isObject(boards)) {
    for (const placeId of PLACES) {
      const list = Object.hasOwn(boards, placeId) ? boards[placeId] : null;
      if (!Array.isArray(list)) continue;
      const entries = list.slice(0, BOARD_SIZE * 2).map(readEntry).filter((entry) => entry !== null);
      if (entries.length > 0) shape.boards[placeId] = entries.toSorted(byPoints).slice(0, BOARD_SIZE);
    }
  }
  if (Array.isArray(names)) {
    for (const name of names.slice(0, NAMES_KEPT).toReversed()) {
      const clean = cleanName(name);
      if (clean) shape.names = newestFirst(clean, shape.names);
    }
  }
  return shape;
}

function readEntry(raw: unknown): BoardEntry | null {
  if (!isObject(raw)) return null;
  const { modelId, points, totaledPercent, at } = raw;
  const name = cleanName(raw.name);
  if (!name || !isVehicle(modelId) || !isNumber(points) || points <= 0) return null;
  return {
    name,
    modelId,
    points: Math.min(POINTS_MOST, Math.round(points)),
    remembered: cleanText(raw.remembered, REMEMBERED_LONGEST) ?? '',
    totaledPercent: isNumber(totaledPercent) ? Math.min(100, Math.max(0, Math.round(totaledPercent * 10) / 10)) : 0,
    at: isNumber(at) && at >= FIRST_DAY && at < 8.64e15 ? Math.round(at) : 0,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
