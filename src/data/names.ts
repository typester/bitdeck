// The characters whose name starts with what was typed, to offer in a field. idc-global's player_lowercase_username_state is
// read by a range on the lower-case name (the relays take >= and <, not LIKE), joined to player_username_state for the name
// as the game writes it and to user_state for the account, so that one picked needs no question more. One read for each
// two-character start, kept for the page's life; longer text only narrows it here. One letter would bring a thousand names.

import { useEffect, useState } from "react";
import { useTask, type Wait } from "#lib/wait.ts";
import { query } from "#relay/oneshot.ts";
import { shapesFor } from "#relay/schema.ts";

export interface FoundPlayer {
  entityId: string;
  identity: string;
  /** As the game writes it. */
  name: string;
}

const GLOBAL = "idc-global";
export const START_CHARS = 2;
export const MAX_SUGGESTIONS = 8;
export const NAME_TABLES = ["player_username_state", "player_lowercase_username_state", "user_state"];
const DEBOUNCE_MS = 250;
const NAME_TEXT = /^[\p{L}\p{N}_]+$/u;
const IDENTITY = /^(0x)?[0-9a-fA-F]{2,128}$/;

/** The lower-case names starting with `text` lie in [lo, hi); null for text no name can start with. */
export function prefixRange(text: string): { lo: string; hi: string } | null {
  const lo = text.toLowerCase();
  if (!NAME_TEXT.test(lo)) return null;
  const chars = [...lo];
  let next = chars.pop()!.codePointAt(0)! + 1;
  if (next >= 0xd800 && next <= 0xdfff) next = 0xe000;
  return { lo, hi: chars.join("") + String.fromCodePoint(next) };
}

/** The first START_CHARS characters, lower-case, once the text holds that many and they can start a name. */
export function startOf(text: string): string | null {
  const chars = [...text.trim().toLowerCase()];
  if (chars.length < START_CHARS) return null;
  const start = chars.slice(0, START_CHARS).join("");
  return prefixRange(start) ? start : null;
}

/** Those whose name starts with `text` (case aside), not in `exclude`, in alphabetical order, at most MAX_SUGGESTIONS. */
export function narrow(players: readonly FoundPlayer[], text: string, exclude: readonly string[]): FoundPlayer[] {
  const typed = text.trim().toLowerCase();
  const out = new Set(exclude.map((n) => n.toLowerCase()));
  return players
    .filter(({ name }) => {
      const key = name.toLowerCase();
      return key.startsWith(typed) && !out.has(key);
    })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name))
    .slice(0, MAX_SUGGESTIONS);
}

/** The players whose lower-case names a condition on player_lowercase_username_state holds, in one question. */
export async function playersWhere(conditions: string[], timeoutMs?: number): Promise<FoundPlayer[]> {
  const of = (table: string, where: string) =>
    `SELECT ${table}.* FROM ${table} JOIN player_lowercase_username_state ON ${table}.entity_id = player_lowercase_username_state.entity_id WHERE ${where}`;
  const rows = await query(GLOBAL, NAME_TABLES, conditions.flatMap((c) => [of("player_username_state", c), of("user_state", c)]), timeoutMs);
  const accounts = new Map((rows.get("user_state") ?? []).map((r) => [String(r.entity_id), String(r.identity)]));
  return (rows.get("player_username_state") ?? []).flatMap((r) => {
    const [entityId, name] = [String(r.entity_id), String(r.username)];
    const raw = accounts.get(entityId) ?? "";
    return IDENTITY.test(raw) ? [{ entityId, identity: raw.startsWith("0x") ? raw : `0x${raw}`, name }] : [];
  });
}

export type FetchNames = (lo: string, hi: string) => Promise<FoundPlayer[]>;

const LOWER = "player_lowercase_username_state.username_lowercase";
/** Someone waits at the field: rather a word that there is no answer, and another try. */
export const ASKED_MS = 12_000;
const fetchNames: FetchNames = (lo, hi) => playersWhere([`${LOWER} >= '${lo}' AND ${LOWER} < '${hi}'`], ASKED_MS);

/** Each start's players once read, and the reads under way. */
export class NameStarts {
  private read = new Map<string, FoundPlayer[]>();
  private reading = new Map<string, Promise<FoundPlayer[]>>();

  constructor(private fetch: FetchNames = fetchNames) {}

  known(start: string): FoundPlayer[] | undefined {
    return this.read.get(start);
  }

  /** The answer on its way, if there is one. */
  coming(start: string): Promise<FoundPlayer[]> | undefined {
    return this.reading.get(start);
  }

  load(start: string): Promise<FoundPlayer[]> {
    const done = this.read.get(start);
    if (done) return Promise.resolve(done);
    let p = this.reading.get(start);
    if (!p) {
      const range = prefixRange(start);
      if (!range) return Promise.resolve([]);
      p = this.fetch(range.lo, range.hi).then(
        (names) => {
          this.read.set(start, names);
          this.reading.delete(start);
          return names;
        },
        (err: unknown) => {
          this.reading.delete(start);
          throw err;
        },
      );
      this.reading.set(start, p);
    }
    return p;
  }
}

export const starts = new NameStarts();

/** The names that hold what was typed anywhere, the likeliest first and none of `exclude`. */
export type Search = (text: string, exclude: readonly string[]) => Promise<string[]>;
let further: Search | null = null;
/** On a site with every name at hand: once it has answered, its names are offered in place of those of one start. */
export const searchBy = (search: Search) => void (further = search);

/** Asks for what every name's answer is read with, before anything is typed. */
export const readyNames = () => void shapesFor(GLOBAL, NAME_TABLES).catch(() => {});

export interface Offered {
  found: Pick<FoundPlayer, "name">[];
  wait: Wait;
  /** No name begins so, not even one that is not to be offered. */
  nobody: boolean;
  again(): void;
}

/** The players to offer under the field: none until two characters are typed and their start has been read. */
export function useNames(text: string, exclude: readonly string[]): Offered {
  const start = startOf(text);
  const [wider, setWider] = useState<{ text: string; names: string[] } | null>(null);
  const out = exclude.join();
  useEffect(() => {
    if (!further || !text.trim()) return;
    let left = false;
    // Where that fails, the names of the start are there still.
    further(text, exclude).then((names) => left || setWider({ text, names }), () => {});
    return () => void (left = true);
  }, [text, out]);
  const [loaded, setLoaded] = useState<{ start: string; players: FoundPlayer[] } | null>(null);
  const { wait, run, stop } = useTask();
  const load = (of: string) => run(() => starts.load(of), (players) => setLoaded({ start: of, players }));

  useEffect(() => {
    if (!start) return;
    const known = starts.known(start);
    if (known) {
      setLoaded({ start, players: known });
      return;
    }
    const timer = setTimeout(() => load(start), DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [start]);

  const players = start && loaded?.start === start ? loaded.players : null;
  const names = wider?.text === text ? wider.names.slice(0, MAX_SUGGESTIONS) : null;
  return {
    found: names ? names.map((name) => ({ name })) : players ? narrow(players, text, exclude) : [],
    // Between the last letter and the question there is a wait too.
    wait: !start || players || names ? "no" : wait === "no" ? "busy" : wait,
    nobody: !!players && !names?.length && !narrow(players, text, []).length,
    again: () => start && load(start),
  };
}
