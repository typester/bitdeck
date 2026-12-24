// Finding characters by name: player_lowercase_username_state gives the entity id, user_state the account identity that
// user_region_state (the region the character is in) is keyed by. Neither changes, so what is found is kept.

import { query } from "#relay/oneshot.ts";

const GLOBAL_MODULE = "idc-global";
const GLOBAL_TABLES = ["player_username_state", "player_lowercase_username_state", "user_state"];

export interface FoundPlayer {
  entityId: string;
  identity: string;
  /** As the game writes it. */
  name: string;
}

const NAME = /^[\p{L}\p{N}_]{1,32}$/u;
const ID = /^\d{1,20}$/;
const IDENTITY = /^(0x)?[0-9a-fA-F]{2,128}$/;
const STORE_KEY = "players:v1";
/** Names asked for one after another go as one question. */
const TOGETHER_MS = 40;

function saved(): Map<string, FoundPlayer> {
  try {
    const entries = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as [string, FoundPlayer][];
    return new Map(entries.filter(([, p]) => ID.test(p.entityId) && IDENTITY.test(p.identity) && NAME.test(p.name)));
  } catch {
    return new Map();
  }
}

/** The players found, by lower-case name. Two reads for them all, none for those found before. */
export async function lookUpAll(names: readonly string[]): Promise<Map<string, FoundPlayer>> {
  const found = saved();
  const missing = names.map((n) => n.toLowerCase()).filter((n) => NAME.test(n) && !found.has(n));
  if (!missing.length) return found;

  const hits = await query(
    GLOBAL_MODULE,
    GLOBAL_TABLES,
    missing.map((n) => `SELECT * FROM player_lowercase_username_state WHERE username_lowercase = '${n}'`),
  );
  const ids = new Map((hits.get("player_lowercase_username_state") ?? []).map((r) => [String(r.username_lowercase), String(r.entity_id)]));
  if (ids.size) {
    const users = await query(
      GLOBAL_MODULE,
      GLOBAL_TABLES,
      [...ids.values()].flatMap((id) => [`SELECT * FROM user_state WHERE entity_id = ${id}`, `SELECT * FROM player_username_state WHERE entity_id = ${id}`]),
    );
    const written = new Map((users.get("player_username_state") ?? []).map((r) => [String(r.entity_id), String(r.username)]));
    const identities = new Map((users.get("user_state") ?? []).map((r) => [String(r.entity_id), String(r.identity)]));
    for (const [name, entityId] of ids) {
      const raw = identities.get(entityId) ?? "";
      if (IDENTITY.test(raw)) found.set(name, { entityId, identity: raw.startsWith("0x") ? raw : `0x${raw}`, name: written.get(entityId) ?? name });
    }
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify([...found]));
  } catch {
    // Not kept: looked up again next time.
  }
  return found;
}

let asked: { names: Set<string>; answer: Promise<Map<string, FoundPlayer>> } | null = null;

/** Null for a name nobody has. */
export async function lookUp(name: string): Promise<FoundPlayer | null> {
  const key = name.trim().toLowerCase();
  if (!asked) {
    const names = new Set<string>();
    const answer = new Promise((r) => setTimeout(r, TOGETHER_MS)).then(() => ((asked = null), lookUpAll([...names])));
    asked = { names, answer };
  }
  asked.names.add(key);
  return (await asked.answer).get(key) ?? null;
}
