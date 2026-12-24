// What the map asks the relays for. A filter stands on the table whose rows are wanted wherever it can: relay.bitjita.com
// answers a join filtered with = on the other one, and then sends no change of it.

import type { Person, Square } from "./messages.ts";
import { MOVING, OUTSIDE, STANDING } from "./region.ts";

export const GLOBAL = "idc-global";
export const GLOBAL_TABLES = ["user_region_state", "signed_in_player_state", "player_username_state"];

const MOBILE = "SELECT mobile_entity_state.* FROM mobile_entity_state JOIN";
const HERE = `WHERE mobile_entity_state.dimension = ${OUTSIDE}`;

/** Every creature of a region: their kinds cannot be compared there. */
export const CREATURES = [
  "SELECT * FROM enemy_mob_monitor_state",
  `${MOBILE} enemy_mob_monitor_state ON mobile_entity_state.entity_id = enemy_mob_monitor_state.entity_id ${HERE}`,
];

/** Everybody signed in there: three quarters of all that a region sends. */
export const PLAYERS = [
  "SELECT * FROM signed_in_player_state",
  `${MOBILE} signed_in_player_state ON mobile_entity_state.entity_id = signed_in_player_state.entity_id ${HERE}`,
  "SELECT player_username_state.* FROM player_username_state JOIN signed_in_player_state ON player_username_state.entity_id = signed_in_player_state.entity_id",
];

const both = (kind: number, where = "") => [
  `SELECT resource_state.* FROM resource_state JOIN location_state ON resource_state.entity_id = location_state.entity_id WHERE resource_state.resource_id = ${kind}${where}`,
  `SELECT location_state.* FROM location_state JOIN resource_state ON location_state.entity_id = resource_state.entity_id WHERE resource_state.resource_id = ${kind}${where}`,
];

export const resources = (kind: number): string[] => [`SELECT * FROM resource_state WHERE resource_id = ${kind}`, both(kind)[1]];

function inside({ e, n, half }: Square): string {
  const between = (column: string, at: number) =>
    ` AND location_state.${column} >= ${Math.round((at - half) * STANDING)} AND location_state.${column} <= ${Math.round((at + half) * STANDING)}`;
  return `${between("x", e)}${between("z", n)} AND location_state.dimension = ${OUTSIDE}`;
}

/** Those outside in a square alone. */
export const resourcesIn = (kinds: number[], square: Square): string[] => kinds.flatMap((k) => both(k, inside(square)));

/** The same without their places, which take a relay 25 times as long: to count them. */
export const kindsIn = (kinds: number[], square: Square): string[] => kinds.map((k) => both(k, inside(square))[0]);

/** The region each character is in, and whether they are signed in, which idc-global knows of every region. */
export const people = (all: Person[]): string[] =>
  all.flatMap((p) => [`SELECT * FROM user_region_state WHERE identity = ${p.identity}`, `SELECT * FROM signed_in_player_state WHERE entity_id = ${p.id}`]);

/** Where they are, and the claims one of them has stood on, which only the region they are in knows. */
export const whereabouts = (ids: string[], knowing: string | undefined): string[] =>
  ids.flatMap((id) => [
    `SELECT * FROM mobile_entity_state WHERE entity_id = ${id}`,
    ...(id === knowing ? [`SELECT * FROM knowledge_claim_state WHERE entity_id = ${id}`] : []),
  ]);

/** The doors of a building's or a cave's inside. */
export const doors = (dimension: number): string[] => [
  `SELECT portal_state.* FROM portal_state JOIN location_state ON portal_state.entity_id = location_state.entity_id WHERE location_state.dimension = ${dimension}`,
];

export const ORDER_TABLES = ["sell_order_state", "buy_order_state"];

export const fromMoving = (x: number, z: number): [number, number] => [x / MOVING, z / MOVING];
