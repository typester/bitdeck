// What the map's worker is asked for and what it tells. It holds the relays' connections and every creature, player and
// resource, so that the page never waits for them.

import type { FeedInfo } from "#relay/feed.ts";

/** Numbers a mark: from where to where (E, N), when it set out and how long it takes, in seconds of the page's clock. */
export const STRIDE = 6;

export interface Person {
  id: string;
  identity: string;
  /** Looked for only while signed in. */
  guest?: boolean;
}

/** A kind of resource wanted, and the group it was picked in. */
export interface Wanted {
  id: number;
  group: string | null;
}

export type Ask =
  /** `close`: near enough to see more than where things lie. */
  | { type: "regions"; regions: number[]; close: boolean }
  /** The places of every region, read anew where they are a day old. */
  | { type: "places" }
  /** The view's middle, and the region there. */
  | { type: "middle"; e: number; n: number; region: number }
  | { type: "kinds"; creatures: number[]; resources: Wanted[] }
  /** Whether everybody about is wanted. */
  | { type: "others"; shown: boolean }
  /** The first is the character whose knowledge of claims counts. */
  | { type: "people"; people: Person[] }
  /** All the regions there are, and the file with their places as they were when the ground was made. */
  | { type: "world"; regions: number[]; places: string }
  | { type: "orders"; region: number }
  | { type: "sleep"; asleep: boolean };

/** A run of one kind's marks: the kind, the first and how many. */
export type Run = [kind: number, first: number, count: number];

export interface Marks {
  data: Float32Array;
  runs: Run[];
}

export type Layer = "creatures" | "resources" | "caves" | "players";
/** The players' one run. */
export const OTHERS = 0;

export type PlaceKind = "claim" | "dungeon" | "temple" | "ruins" | "event" | "tree" | "watchtower" | "cave";

export interface Place {
  id: string;
  kind: PlaceKind;
  name: string;
  e: number;
  n: number;
  services: string[];
  /** Of a player's claim. */
  tier?: number;
}

export interface Waystone {
  name: string;
  claim: string;
  town: boolean;
  /** Whether a teleport lands there: a Departure Waystone only sends. */
  receives: boolean;
  kind: string;
  e: number;
  n: number;
}

export interface Bank {
  name: string;
  e: number;
  n: number;
}

export interface Places {
  region: number;
  places: Place[];
  stones: Waystone[];
  banks: Bank[];
}

/** A character watched, as last told. */
export interface Whereabouts {
  id: string;
  region: number | null;
  online: boolean | null;
  /** The numbers of a mark: where they are, or went in. */
  path: number[] | null;
  /** In a building or a cave. */
  inside: boolean;
  toward: [number, number] | null;
  /** Nobody has said yet where they are. */
  sought: boolean;
}

/** What was asked for and has not come yet: the kinds of resource by number. */
export interface Waiting {
  creatures: boolean;
  players: boolean;
  resources: number[];
}

export interface Square {
  e: number;
  n: number;
  half: number;
}

export type Told =
  /** Region 0 is no region: the kinds too many for one, round the view's middle. */
  | ({ type: "marks"; layer: Layer; region: number; ids?: string[]; names?: string[] } & Marks)
  | { type: "counts"; layer: "creatures" | "resources"; region: number; counts: [number, number][] }
  /** The kinds a region holds too many of. */
  | { type: "over"; region: number; kinds: number[] }
  | { type: "near"; square: Square | null; kinds: number[] }
  | ({ type: "places" } & Places)
  | { type: "person"; person: Whereabouts }
  /** `heard`: how many asks had come by then, so that the page knows whether its last is among them. */
  | ({ type: "waiting"; heard: number } & Waiting)
  /** The claims the character has stood on, in every region. */
  | { type: "known"; claims: string[] }
  /** How many things each claim's market sells, and buys. */
  | { type: "orders"; region: number; claims: [string, number, number][] }
  /** Null while nothing live is asked for. */
  | { type: "link"; info: FeedInfo | null }
  | { type: "gone"; region: number };
