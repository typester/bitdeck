// What a player is doing, from player_action_state: a row for each layer of their character. The Base layer holds a
// craft, a gathering (Extract), building or terraforming with its recipe; the UpperBody layer an attack, its combat
// action as the recipe and the enemy as the target. An attack's row turns to None between shots and keeps its target,
// so an UpperBody row with a target counts as an attack whatever its type says.

import type { Row } from "#relay/schema.ts";

/** An action older than this is over: longer than the 45 s between a lure's animals, so a hunter waiting stays on. */
export const RECENT_MS = 90_000;

export type Activity =
  | { kind: "craft"; recipeId: number }
  | { kind: "extract"; recipeId: number }
  | { kind: "attack"; target: string }
  | { kind: "build" }
  | { kind: "terraform" }
  | { kind: "idle" };

export interface ActionRow {
  layer: string;
  type: string;
  recipeId: number | null;
  target: string | null;
  startMs: number;
}

export function actionRowOf(r: Row): ActionRow {
  return {
    layer: String(r.layer ?? "").toLowerCase(),
    type: String(r.action_type ?? "").toLowerCase(),
    recipeId: r.recipe_id == null ? null : Number(r.recipe_id),
    target: r.target == null ? null : String(r.target),
    startMs: Number(r.start_time ?? 0),
  };
}

function activityOf(row: ActionRow): Activity | null {
  if (row.layer === "upperbody") return row.target !== null && row.recipeId !== null ? { kind: "attack", target: row.target } : null;
  if (row.type === "craft" && row.recipeId !== null) return { kind: "craft", recipeId: row.recipeId };
  if (row.type === "extract" && row.recipeId !== null) return { kind: "extract", recipeId: row.recipeId };
  if (row.type === "build") return { kind: "build" };
  if (row.type === "terraform") return { kind: "terraform" };
  return null;
}

/** The latest action within RECENT_MS, or idle. */
export function currentActivity(rows: ActionRow[], now: number): Activity {
  let best: { at: number; activity: Activity } | null = null;
  for (const row of rows) {
    const activity = activityOf(row);
    if (!activity || now - row.startMs > RECENT_MS) continue;
    if (!best || row.startMs > best.at) best = { at: row.startMs, activity };
  }
  return best?.activity ?? { kind: "idle" };
}

export interface ActivityText {
  /** The bold first part: a verb, a skill or a state. */
  label: string;
  detail: string;
  quiet: boolean;
}

/** Where the skill an action trains is read; undefined while not known yet. */
export interface SkillSources {
  craftSkill(recipeId: number): number | null | undefined;
  extractionSkill(recipeId: number): number | null | undefined;
  targetSkill(target: string): number | null | undefined;
  construction: number | null;
}

/** The skill an activity gives XP to, or null when none or not known yet. */
export function activitySkill(a: Activity, s: SkillSources): number | null {
  switch (a.kind) {
    case "craft":
      return s.craftSkill(a.recipeId) ?? null;
    case "extract":
      return s.extractionSkill(a.recipeId) ?? null;
    case "attack":
      return s.targetSkill(a.target) ?? null;
    case "build":
    case "terraform":
      return s.construction;
    case "idle":
      return null;
  }
}

/**
 * What a board's Now column says: a skill board shows only the work of its own skill, and other work as the skill's
 * name alone, muted; a Total board shows any work.
 */
export function nowText(
  text: ActivityText,
  skillId: number | null,
  board: { total: boolean; skillId: number | null },
  skillName: (id: number) => string | undefined,
): ActivityText {
  if (board.total || skillId === null || skillId === board.skillId) return text;
  const name = skillName(skillId);
  return name ? { label: name, detail: "", quiet: true } : text;
}

/** "Harvest Ornate Animal Output" as "Harvest" and "Ornate Animal Output". */
export function splitVerb(name: string): { label: string; detail: string } {
  const i = name.indexOf(" ");
  return i < 0 ? { label: name, detail: "" } : { label: name.slice(0, i), detail: name.slice(i + 1) };
}
