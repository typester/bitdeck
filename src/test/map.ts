// Rows as both relays send them, and the shapes of their tables, for the map's tests. Every id and name is made up.

import type { TableUpdate } from "#relay/protocol.ts";
import type { Shape } from "#relay/schema.ts";
import type { Shapes } from "#map/rows.ts";

const SPOT: Shape = { p: [["x", "num"], ["z", "num"], ["dimension", "num"]] };
const unit = (...names: string[]): Shape => ({ s: names.map((n) => [n, { p: [] }]) });
const table = (...columns: [string, Shape][]) => ({ pk: [columns[0][0]], shape: { p: columns } });

export const SHAPES: Shapes = {
  enemy_mob_monitor_state: table(["entity_id", "big"], ["enemy_type", unit("None", "Ox", "Yagi")], ["herd_entity_id", "big"], ["herd_location", SPOT]),
  mobile_entity_state: table(
    ["entity_id", "big"],
    ["chunk_index", "big"],
    ["timestamp", "big"],
    ["location_x", "num"],
    ["location_z", "num"],
    ["destination_x", "num"],
    ["destination_z", "num"],
    ["dimension", "num"],
    ["is_walking", "bool"],
  ),
  user_region_state: table(["identity", { x: true }], ["region_id", "num"]),
  signed_in_player_state: table(["entity_id", "big"]),
  player_username_state: table(["entity_id", "big"], ["username", "str"]),
  resource_state: table(["entity_id", "big"], ["resource_id", "num"], ["direction_index", "num"]),
  location_state: table(["entity_id", "big"], ["chunk_index", "big"], ["x", "num"], ["z", "num"], ["dimension", "num"]),
  knowledge_claim_state: table(["entity_id", "big"], ["entries", { a: { p: [["entity_id", "big"], ["state", unit("Unknown", "Discovered", "Acquired")]] } }]),
  claim_state: table(["entity_id", "big"], ["owner_player_entity_id", "big"], ["owner_building_entity_id", "big"], ["name", "str"], ["neutral", "bool"]),
  claim_local_state: table(["entity_id", "big"], ["supplies", "num"], ["location", { s: [["some", SPOT], ["none", { p: [] }]] }]),
  dungeon_state: table(["entity_id", "big"], ["location", SPOT]),
  bank_state: table(["building_entity_id", "big"], ["claim_entity_id", "big"], ["coordinates", SPOT]),
  regional_bank_state: table(["building_entity_id", "big"], ["claim_entity_id", "big"], ["coordinates", SPOT]),
  marketplace_state: table(["building_entity_id", "big"], ["claim_entity_id", "big"], ["coordinates", SPOT]),
  claim_tech_state: table(["entity_id", "big"], ["learned", { a: "num" }], ["researching", "num"]),
  waystone_state: table(["building_entity_id", "big"], ["claim_entity_id", "big"], ["coordinates", SPOT]),
  building_state: table(["entity_id", "big"], ["claim_entity_id", "big"], ["direction_index", "num"], ["building_description_id", "num"]),
  portal_state: table(["entity_id", "big"], ["target_building_entity_id", "big"], ["destination_x", "num"], ["destination_z", "num"], ["destination_dimension", "num"]),
};

export const rows = (name: string, inserts: unknown[], deletes: unknown[] = []): TableUpdate => ({ table: name, inserts, deletes });

/** In tiles, as every place here. */
export const creature = (id: string, kind: number, e: number, n: number, dimension = 1) => [id, [kind, []], "0", [e * 3, n * 3, dimension]];
export const moving = (id: string, e: number, n: number, dimension = 1) => [id, "0", "0", e * 3000, n * 3000, e * 3000, n * 3000, dimension, false];
export const standing = (id: string, e: number, n: number, dimension = 1) => [id, "0", e * 3, n * 3, dimension];
