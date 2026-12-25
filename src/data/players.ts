// Finding characters by name, with the account identity that user_region_state (the region a character is in) is keyed by.
// Neither changes, so what is found is kept.

import { ASKED_MS, playersWhere, startOf, starts, type FoundPlayer } from "./names.ts";

export type { FoundPlayer };

const NAME = /^[\p{L}\p{N}_]{1,32}$/u;
const ID = /^\d{1,20}$/;
const IDENTITY = /^(0x)?[0-9a-fA-F]{2,128}$/;
const STORE_KEY = "players:v1";
/** Names asked for one after another go as one question. */
const TOGETHER_MS = 40;

function saved(): Map<string, FoundPlayer> {
  try {
    const entries = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as [string, FoundPlayer][];
    return new Map(entries.filter(([, p]) => ID.test(p.entityId) && IDENTITY.test(p.identity) && p.name && NAME.test(p.name)));
  } catch {
    return new Map();
  }
}

function keep(found: Map<string, FoundPlayer>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify([...found]));
  } catch {
    // Not kept: looked up again next time.
  }
}

/** One found before, or offered under a field. */
function known(key: string, found = saved()): FoundPlayer | undefined {
  const offered = () => starts.known(startOf(key) ?? "")?.find((p) => p.name.toLowerCase() === key);
  return found.get(key) ?? offered();
}

/** The players found, by lower-case name. One read for them all, none for those known. */
export async function lookUpAll(names: readonly string[]): Promise<Map<string, FoundPlayer>> {
  const found = saved();
  const wanted = names.map((n) => n.toLowerCase()).filter((n) => NAME.test(n) && !found.has(n));
  if (!wanted.length) return found;
  const missing: string[] = [];
  for (const n of wanted) {
    const p = known(n, found);
    if (p) found.set(n, p);
    else missing.push(n);
  }
  if (missing.length) {
    const players = await playersWhere(missing.map((n) => `player_lowercase_username_state.username_lowercase = '${n}'`), ASKED_MS);
    for (const p of players) found.set(p.name.toLowerCase(), p);
  }
  keep(found);
  return found;
}

let asked: { names: Set<string>; answer: Promise<Map<string, FoundPlayer>> } | null = null;

/** Null for a name nobody has. */
export async function lookUp(name: string): Promise<FoundPlayer | null> {
  const key = name.trim().toLowerCase();
  await starts.coming(startOf(key) ?? "");
  if (known(key)) return (await lookUpAll([key])).get(key)!;
  if (!asked) {
    const names = new Set<string>();
    const answer = new Promise((r) => setTimeout(r, TOGETHER_MS)).then(() => ((asked = null), lookUpAll([...names])));
    asked = { names, answer };
  }
  asked.names.add(key);
  return (await asked.answer).get(key) ?? null;
}
