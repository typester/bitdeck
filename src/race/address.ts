// The boards in the address, so that a link or a bookmark opens the same race: ?s=<token>, the token a
// msgpack map in base64url without padding.
//   v  format version (1); keys a reader does not know are skipped
//   p  the players' names, each once over every board, in the order they first appear
//   b  the boards, each [skill, [indexes into p]]: a skill_desc id, TOTAL_XP, TOTAL_LEVEL, or nil when none is picked
//   w  the XP/h window in minutes, left out at the default

import { decode, encode } from "@msgpack/msgpack";
import { DEFAULT_WINDOW, WINDOWS, type WindowMinutes } from "./rate.ts";

export const TOTAL_XP = -1;
export const TOTAL_LEVEL = -2;

export interface BoardSelection {
  /** A skill's id, TOTAL_XP or TOTAL_LEVEL; null until one is picked. */
  skill: number | null;
  players: string[];
}

export interface Selection {
  boards: BoardSelection[];
  windowMin: WindowMinutes;
}

/** Different players on the whole page, every board together. */
export const MAX_PLAYERS = 30;
export const MAX_BOARDS = 12;
const FORMAT_VERSION = 1;
const NAME = /^[\p{L}\p{N}_]{1,32}$/u;

export const emptyBoard = (): BoardSelection => ({ skill: null, players: [] });

/** Names trimmed, valid, each once (case aside), in their first order, at most MAX_PLAYERS. */
export function cleanPlayers(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!NAME.test(name) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_PLAYERS) break;
  }
  return out;
}

/** Every board's players together, each once (case aside), in the order they first appear. */
export function allPlayers(boards: BoardSelection[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const b of boards) {
    for (const name of b.players) {
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

const skillOf = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** Boards cleaned, at most MAX_BOARDS, keeping no more than MAX_PLAYERS different players over all of them. */
export function cleanBoards(boards: BoardSelection[]): BoardSelection[] {
  const kept = new Set<string>();
  const out = boards.slice(0, MAX_BOARDS).map((b) => {
    const players = cleanPlayers(b.players).filter((name) => {
      const key = name.toLowerCase();
      if (kept.has(key)) return true;
      if (kept.size >= MAX_PLAYERS) return false;
      kept.add(key);
      return true;
    });
    return { skill: skillOf(b.skill), players };
  });
  return out.length ? out : [emptyBoard()];
}

function windowOf(v: unknown): WindowMinutes | null {
  return typeof v === "number" && (WINDOWS as readonly number[]).includes(v) ? (v as WindowMinutes) : null;
}

const isEmpty = (b: BoardSelection) => b.skill === null && !b.players.length;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The token for a selection, or "" when no board holds anything. */
export function encodeSelection(sel: Selection): string {
  const boards = sel.boards.filter((b) => !isEmpty(b));
  if (!boards.length) return "";
  const players = allPlayers(boards);
  const index = new Map(players.map((name, i) => [name.toLowerCase(), i]));
  const map: Record<string, unknown> = {
    v: FORMAT_VERSION,
    p: players,
    b: boards.map((b) => [b.skill, b.players.map((name) => index.get(name.toLowerCase())!)]),
  };
  if (sel.windowMin !== DEFAULT_WINDOW) map.w = sel.windowMin;
  return toBase64Url(encode(map));
}

/** The selection a token holds, or null when it can't be read or names no board. */
export function decodeSelection(token: string): Selection | null {
  const bytes = fromBase64Url(token);
  if (!bytes?.length) return null;
  let map: unknown;
  try {
    map = decode(bytes);
  } catch {
    return null;
  }
  if (!map || typeof map !== "object" || Array.isArray(map)) return null;
  const { v, p, b, w } = map as Record<string, unknown>;
  if (v !== FORMAT_VERSION || !Array.isArray(p) || !Array.isArray(b)) return null;
  const names = p.map((n) => (typeof n === "string" ? n : ""));
  const boards: BoardSelection[] = b.flatMap((entry) => {
    if (!Array.isArray(entry)) return [];
    const [skill, picks] = entry;
    const players = Array.isArray(picks)
      ? picks.flatMap((i) => (typeof i === "number" && Number.isInteger(i) && names[i] ? [names[i]] : []))
      : [];
    return [{ skill: skillOf(skill), players }];
  });
  const cleaned = cleanBoards(boards).filter((board) => !isEmpty(board));
  return cleaned.length ? { boards: cleaned, windowMin: windowOf(w) ?? DEFAULT_WINDOW } : null;
}

/** The selection an address's search holds, or null without one that can be read. */
export function selectionOf(search: string): Selection | null {
  const token = new URLSearchParams(search).get("s");
  return token ? decodeSelection(token) : null;
}

export function searchOf(sel: Selection): string {
  const token = encodeSelection(sel);
  return token ? `?s=${token}` : "";
}

/** Adds an empty board; null when the page already has MAX_BOARDS. */
export function addBoard(sel: Selection): Selection | null {
  if (sel.boards.length >= MAX_BOARDS) return null;
  return { ...sel, boards: [...sel.boards, emptyBoard()] };
}

/** Takes a board away; the last one left is emptied instead. */
export function removeBoard(sel: Selection, index: number): Selection {
  const boards = sel.boards.filter((_, i) => i !== index);
  return { ...sel, boards: boards.length ? boards : [emptyBoard()] };
}

export function setBoardSkill(sel: Selection, index: number, skill: number): Selection {
  return { ...sel, boards: sel.boards.map((b, i) => (i === index ? { ...b, skill } : b)) };
}

/** Adds a player to a board; null when the name is not a name, already on that board, or one too many for the page. */
export function addPlayerTo(sel: Selection, index: number, raw: string): Selection | null {
  const [name] = cleanPlayers([raw]);
  const board = sel.boards[index];
  if (!name || !board) return null;
  const key = name.toLowerCase();
  if (board.players.some((p) => p.toLowerCase() === key)) return null;
  const everyone = allPlayers(sel.boards);
  if (!everyone.some((p) => p.toLowerCase() === key) && everyone.length >= MAX_PLAYERS) return null;
  return { ...sel, boards: sel.boards.map((b, i) => (i === index ? { ...b, players: [...b.players, name] } : b)) };
}

export function removePlayerFrom(sel: Selection, index: number, key: string): Selection {
  return {
    ...sel,
    boards: sel.boards.map((b, i) => (i === index ? { ...b, players: b.players.filter((p) => p.toLowerCase() !== key) } : b)),
  };
}
