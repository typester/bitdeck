// What a board shows, and who comes before whom on it.

import { levelOf, xpForLevel } from "#levels.ts";
import type { ActivityText } from "./activity.ts";
import { TOTAL_LEVEL, TOTAL_XP } from "./address.ts";
import type { Skill } from "./descs.ts";

export type Lookup = "looking" | "found" | "missing" | "failed";

export interface PlayerChip {
  key: string;
  name: string;
  lookup: Lookup;
}

export type BoardKind = "skill" | "total-xp" | "total-level";

export interface BoardRow {
  key: string;
  name: string;
  online: boolean | null;
  /** The skill's level, or the total level on a Total board. */
  level: number;
  /** How far into the level, on a skill board. */
  pct: number | null;
  /** The skill's XP, or the total XP on a Total board. */
  xp: number;
  /** To the player above: XP, or levels on a Total level board. */
  behind: number | null;
  perHour: number | null;
  measuring: boolean;
  activity: ActivityText | null;
}

export interface BoardView {
  id: number;
  /** As picked: a skill's id, TOTAL_XP or TOTAL_LEVEL. */
  skill: number | null;
  /** null until a skill is picked and known. */
  kind: BoardKind | null;
  title: string | null;
  chips: PlayerChip[];
  rows: BoardRow[];
  /** The board's players that are not rows, after them. */
  unranked: Unranked[];
}

/**
 * A player the board can't rank: one whose name or data has not come yet, one on a board without a skill to rank by,
 * or a name no player has.
 */
export interface Unranked {
  key: string;
  name: string;
  state: "waiting" | "unranked" | "missing";
}

/** The players that are not among the rows, in the board's order: those still to come first, names not found last. */
export function unrankedOf(chips: readonly PlayerChip[], rowKeys: ReadonlySet<string>, ranking: boolean): Unranked[] {
  const pending: Unranked[] = [];
  const missing: Unranked[] = [];
  for (const c of chips) {
    if (rowKeys.has(c.key)) continue;
    if (c.lookup === "missing") missing.push({ key: c.key, name: c.name, state: "missing" });
    else pending.push({ key: c.key, name: c.name, state: ranking ? "waiting" : "unranked" });
  }
  return [...pending, ...missing];
}

export interface Ranked {
  key: string;
  name: string;
  xp: number;
  level: number;
}

/** Highest first (by XP, or by level then XP), ties by name; each with what it trails the one above by. */
export function rank<T extends Ranked>(rows: T[], by: "xp" | "level" = "xp"): (T & { behind: number | null })[] {
  const score = (r: T) => (by === "level" ? r.level : r.xp);
  const sorted = [...rows].sort((a, b) => score(b) - score(a) || b.xp - a.xp || a.name.localeCompare(b.name));
  return sorted.map((r, i) => ({ ...r, behind: i === 0 ? null : score(sorted[i - 1]) - score(r) }));
}

/** How far into its level an XP total is, 0 to 1, by the game's curve. */
export function levelProgress(xp: number): { level: number; pct: number } {
  const level = levelOf(xp);
  const lo = xpForLevel(level);
  const hi = xpForLevel(level + 1);
  return { level, pct: hi > lo ? Math.min(1, Math.max(0, (xp - lo) / (hi - lo))) : 1 };
}

/** What a board ranks by, from what was picked; a skill counts once the game data knows it. */
export function boardKind(skill: number | null, skills: Skill[]): { kind: BoardKind | null; skillId: number | null; title: string | null } {
  if (skill === TOTAL_XP) return { kind: "total-xp", skillId: null, title: "Total XP" };
  if (skill === TOTAL_LEVEL) return { kind: "total-level", skillId: null, title: "Total level" };
  const found = skills.find((s) => s.id === skill);
  return found ? { kind: "skill", skillId: found.id, title: found.name } : { kind: null, skillId: null, title: null };
}
