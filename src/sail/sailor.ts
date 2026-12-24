// The boats there are, and what a character's own sailing adds to them, from the relays.

import { levelOf } from "#levels.ts";
import { query } from "#relay/oneshot.ts";
import type { Row } from "#relay/schema.ts";

export interface BoatKind {
  id: number;
  name: string;
  /** World units a second on the ocean by the coasts, and in the open. */
  ocean: number;
  open: number;
  /** How much the wind moves it. */
  wind: number;
}

export interface Sailor {
  level: number;
  /** The stat for boats, 1 for none. */
  boost: number;
  /** The boats they have, by kind, and the one they sit in. */
  has: number[];
  aboard: number | null;
}

/** `SkillType` and `CharacterStatType` numbers. */
const [SAILING, BOAT_SPEED] = [21, 85];
/** Nobody can have these. */
const NOT_PLAYERS = /^(Cheater|Fisherman)'s /;

const values = (v: unknown): unknown[] => (v && typeof v === "object" ? Object.values(v) : []);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** What the wind moves are the boats. */
export function boatsOf(rows: Row[]): BoatKind[] {
  return rows
    .filter((r) => Number(r.affected_by_wind) > 0 && !NOT_PLAYERS.test(String(r.name)))
    .map((r) => {
      const speed = new Map(list(r.speed).map((s) => [String(values(s)[0]).toLowerCase(), Number(values(s)[1])]));
      return { id: Number(r.id), name: String(r.name), ocean: speed.get("ocean") ?? 0, open: speed.get("oceanbiome") ?? 0, wind: Number(r.affected_by_wind) };
    })
    .filter((b) => b.ocean > 0)
    .sort((a, b) => a.open * (1 + a.wind) - b.open * (1 + b.wind) || a.name.localeCompare(b.name));
}

export const readBoats = async (): Promise<BoatKind[]> => boatsOf((await query("idc-global", ["deployable_desc"], ["SELECT * FROM deployable_desc"])).get("deployable_desc") ?? []);

export async function readSailor(id: string, region: number): Promise<Sailor> {
  const tables = ["experience_state", "character_stats_state", "deployable_state_v2", "mounting_state"];
  const rows = await query(`idc-${region}`, tables, [
    `SELECT * FROM experience_state WHERE entity_id = ${id}`,
    `SELECT * FROM character_stats_state WHERE entity_id = ${id}`,
    `SELECT * FROM deployable_state_v2 WHERE owner_id = ${id}`,
    `SELECT * FROM mounting_state WHERE entity_id = ${id}`,
  ]);
  const first = (table: string) => rows.get(table)?.[0];
  const sailing = list(first("experience_state")?.experience_stacks).map(values).find(([skill]) => Number(skill) === SAILING);
  const owned = rows.get("deployable_state_v2") ?? [];
  const seat = first("mounting_state")?.deployable_entity_id;
  return {
    level: levelOf(Number(sailing?.[1] ?? 0)),
    boost: Number(list(first("character_stats_state")?.values)[BOAT_SPEED] ?? 1),
    has: owned.map((r) => Number(r.deployable_description_id)),
    aboard: Number(owned.find((r) => r.entity_id === seat)?.deployable_description_id ?? NaN) || null,
  };
}
