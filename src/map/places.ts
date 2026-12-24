// A region's places. Every one is a claim: the game names a neutral one after its building and place, "Ferralith Cave
// (N: 5427, E: 9284)", and a neutral one with a name of its own is a ruined town.

import type { TableUpdate } from "#relay/protocol.ts";
import type { Bank, Place, PlaceKind, Places, Waystone } from "./messages.ts";
import type { Mouths } from "./region.ts";
import { insertsOf, reader, type Shapes } from "./rows.ts";

export const PLACE_TABLES = [
  "claim_state",
  "claim_local_state",
  "dungeon_state",
  "bank_state",
  "regional_bank_state",
  "marketplace_state",
  "waystone_state",
  "claim_tech_state",
  "building_state",
  "portal_state",
  "location_state",
];

export const PLACE_QUERIES = [
  ...PLACE_TABLES.slice(0, 8).map((t) => `SELECT * FROM ${t}`),
  "SELECT building_state.* FROM building_state JOIN waystone_state ON building_state.entity_id = waystone_state.building_entity_id",
  "SELECT * FROM portal_state WHERE destination_dimension = 1",
  "SELECT location_state.* FROM location_state JOIN portal_state ON location_state.entity_id = portal_state.entity_id WHERE portal_state.destination_dimension = 1",
];

const SUFFIX = / \(N: -?\d+, E: -?\d+\)$/;
const shortName = (name: string) => name.replace(SUFFIX, "");

export function kindOf(name: string, neutral: boolean, dungeon: boolean): PlaceKind | null {
  if (!neutral) return "claim";
  if (dungeon) return "dungeon";
  if (!SUFFIX.test(name)) return "ruins";
  const base = shortName(name);
  if (base.endsWith(" Cave")) return "cave";
  if (base === "Watchtower") return "watchtower";
  if (base === "Maker's Tree") return "tree";
  if (base.endsWith("Temple Entrance")) return "temple";
  if (base.endsWith(" Dungeon") || base.endsWith("Mine Entrance")) return "dungeon";
  if (base.endsWith("Hexite Reservoir") || base.endsWith("Hexite Vault")) return "event";
  return null;
}

/** By `building_desc`'s ids: where a teleport lands, and the one kind that only sends. */
const STONES: Record<number, [string, boolean]> = {
  2025734892: ["Destination Waystone", true],
  205715693: ["Legacy Waystone", true],
  359099015: ["Ruined Waystone", true],
  911652136: ["Departure Waystone", false],
};

/** "T10 Township or Homestead", after which nothing comes. */
const LAST_TECH = 442389180;
/**
 * A claim's tier as players have it. "Tier 9" among the techs it has learned (`claim_tech_desc`'s 200 to 1000 are "Tier 2"
 * to "Tier 10") is what a claim of tier 8 may go on with.
 */
const tierOf = (learned: number[]) =>
  learned.includes(LAST_TECH) ? 10 : Math.max(1, ...learned.filter((id) => id >= 200 && id <= 1000 && id % 100 === 0).map((id) => id / 100 - 1));

interface Spot {
  x: number;
  z: number;
  dimension: number;
}

/** Where the first of these doors that leads outside comes out. */
export function wayOut(shapes: Shapes, tables: TableUpdate[]): [number, number] | null {
  const read = reader(shapes.portal_state.shape, ["destination_x", "destination_z", "destination_dimension"]);
  const out = insertsOf(tables, "portal_state").map(read).find(([, , dimension]) => dimension === 1);
  return out ? [out[0] / 3, out[1] / 3] : null;
}

/** A building's small hex is kept in axial coordinates. */
const fromAxial = ({ x, z }: Spot) => ({ e: (x + z / 2) / 3, n: z / 3 });

export function readPlaces(region: number, shapes: Shapes, tables: TableUpdate[]): { places: Places; mouths: Mouths } {
  const rows = (table: string, names: string[]) => insertsOf(tables, table).map(reader(shapes[table].shape, names));
  const where = new Map(rows("claim_local_state", ["entity_id", "location"]).map(([id, at]) => [id, at as Spot | null]));
  const dungeons = new Set(rows("dungeon_state", ["entity_id"]).map(([id]) => id));
  const has = (table: string) => new Set(rows(table, ["claim_entity_id"]).map(([id]) => id));
  const services = (
    [["Bank", "bank_state"], ["Regional Bank", "regional_bank_state"], ["Market", "marketplace_state"], ["Waystone", "waystone_state"]] as const
  ).map(([name, table]) => [name, has(table)] as const);
  const claims = new Map(
    rows("claim_state", ["entity_id", "owner_building_entity_id", "name", "neutral"]).map(([id, building, name, neutral]) => [id as string, { building, name, neutral }]),
  );

  const tiers = new Map(rows("claim_tech_state", ["entity_id", "learned"]).map(([id, learned]) => [id as string, tierOf(learned)]));

  const places: Place[] = [];
  for (const [id, { building, name, neutral }] of claims) {
    const at = where.get(id);
    const kind = at?.dimension === 1 && kindOf(name, neutral, dungeons.has(building));
    if (kind) places.push({ id, kind, name: shortName(name), e: at.x / 3, n: at.z / 3, services: services.flatMap(([s, of]) => (of.has(id) ? [s] : [])), ...(neutral ? {} : { tier: tiers.get(id) }) });
  }

  const descriptions = new Map(rows("building_state", ["entity_id", "building_description_id"]).map(([id, d]) => [id, d]));
  const stones: Waystone[] = [];
  for (const [building, claim, at] of rows("waystone_state", ["building_entity_id", "claim_entity_id", "coordinates"])) {
    const of = claims.get(claim);
    // The server refuses a stone nobody has claimed.
    if (at.dimension !== 1 || !of) continue;
    const [kind, receives] = STONES[descriptions.get(building) as number] ?? ["Waystone", false];
    stones.push({ name: shortName(of.name), claim, town: of.neutral, kind, receives, ...fromAxial(at) });
  }
  const banks: Bank[] = rows("regional_bank_state", ["claim_entity_id", "coordinates"]).flatMap(([claim, at]) =>
    at.dimension === 1 ? [{ name: shortName(claims.get(claim)?.name ?? ""), ...fromAxial(at) }] : [],
  );

  // A portal that stands inside a cave and leads outside is that cave's way out.
  const inside = new Map(rows("location_state", ["entity_id", "dimension"]).filter(([, d]) => d !== 1).map(([id, d]) => [id, d as number]));
  const mouths: Mouths = new Map();
  for (const [id, x, z, dimension] of rows("portal_state", ["entity_id", "destination_x", "destination_z", "destination_dimension"])) {
    const cave = inside.get(id);
    if (dimension === 1 && cave !== undefined && !mouths.has(cave)) mouths.set(cave, [x / 3, z / 3]);
  }
  return { places: { region, places, stones, banks }, mouths };
}
