// Names to offer in a field: the characters whose name starts with what was typed. idc-global's
// player_lowercase_username_state is read by a range on the lower-case name (the relays take >= and <, not LIKE), joined
// to player_username_state for the name as the game writes it. One read for each two-character start, kept for the
// page's life; longer text only narrows it here. One letter would bring a thousand names or more.

import { useEffect, useState } from "react";
import { query } from "#relay/oneshot.ts";
import { GLOBAL_MODULE } from "#race/descs.ts";

export const START_CHARS = 2;
export const MAX_SUGGESTIONS = 8;
const DEBOUNCE_MS = 250;
const NAME_TEXT = /^[\p{L}\p{N}_]+$/u;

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

/** Names starting with `text` (case aside), not in `exclude`, in alphabetical order, at most MAX_SUGGESTIONS. */
export function narrow(names: readonly string[], text: string, exclude: readonly string[]): string[] {
  const typed = text.trim().toLowerCase();
  const out = new Set(exclude.map((n) => n.toLowerCase()));
  return names
    .filter((n) => {
      const key = n.toLowerCase();
      return key.startsWith(typed) && !out.has(key);
    })
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b))
    .slice(0, MAX_SUGGESTIONS);
}

export type FetchNames = (lo: string, hi: string) => Promise<string[]>;

const fetchNames: FetchNames = async (lo, hi) => {
  const rows = await query(
    GLOBAL_MODULE,
    ["player_username_state", "player_lowercase_username_state"],
    [
      "SELECT player_username_state.* FROM player_username_state JOIN player_lowercase_username_state" +
        " ON player_username_state.entity_id = player_lowercase_username_state.entity_id" +
        ` WHERE player_lowercase_username_state.username_lowercase >= '${lo}'` +
        ` AND player_lowercase_username_state.username_lowercase < '${hi}'`,
    ],
  );
  return (rows.get("player_username_state") ?? []).map((r) => String(r.username));
};

/** Each start's names once read, and the reads under way. */
export class NameStarts {
  private read = new Map<string, string[]>();
  private reading = new Map<string, Promise<string[]>>();

  constructor(private fetch: FetchNames = fetchNames) {}

  known(start: string): string[] | undefined {
    return this.read.get(start);
  }

  load(start: string): Promise<string[]> {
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

const starts = new NameStarts();

/** The names to offer under the field: none until two characters are typed and their start has been read. */
export function useNameSuggestions(text: string, exclude: readonly string[]): string[] {
  const start = startOf(text);
  const [loaded, setLoaded] = useState<{ start: string; names: string[] } | null>(null);

  useEffect(() => {
    if (!start) return;
    const known = starts.known(start);
    if (known) {
      setLoaded({ start, names: known });
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      starts.load(start).then(
        (names) => {
          if (live) setLoaded({ start, names });
        },
        () => {
          // Nothing offered; the field still takes a typed name.
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [start]);

  if (!start || loaded?.start !== start) return [];
  return narrow(loaded.names, text, exclude);
}
