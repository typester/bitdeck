// What the planner's worker is asked and what it tells. Places are in tiles, east and north.

export type Place = [e: number, n: number];

export interface BoatInWind {
  ocean: number;
  open: number;
  /** How much the wind moves it. */
  wind: number;
  level: number;
  /** The character's stat for boats, 1 for none. */
  boost: number;
}

export interface Turn {
  e: number;
  n: number;
  /** From the one before. */
  seconds: number;
  tiles: number;
}

/** A way by sea: its first point is where it puts to sea, its last where it lands. */
export interface Way {
  turns: Turn[];
  /** The point headed for. */
  next: number;
  seconds: number;
  tiles: number;
  /** Seconds less than the shortest way takes; null until that is known. */
  saves: number | null;
  /** Tiles on foot before it and after it. */
  walk: [number, number];
  /** At the landing. */
  there: boolean;
}

export type PlannerAsk =
  | { type: "sail"; id: number; to: Place; from: Place; boat: BoatInWind; byHand: boolean }
  /** Where the boat is now. */
  | { type: "at"; id: number; at: Place }
  | { type: "winds"; id: number; from: Place; step: Place; across: number; up: number };

export type PlannerTold =
  | { type: "way"; id: number; way: Way | null }
  /** Degrees from east toward north, row by row from the south; NaN where there is no sea. */
  | { type: "winds"; id: number; degrees: Float32Array }
  /** With what it was asked last, whether that had an answer or not. */
  | { type: "done" };
