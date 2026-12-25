import { describe, expect, it } from "vitest";
import { actionRowOf, activitySkill, currentActivity, heldAfter, HOLD_MS, nowText, RECENT_MS, splitVerb, type SkillSources } from "#race/activity.ts";
import { craftName, interactionOf, placementOf, type Craft } from "#race/descs.ts";

const NOW = 1_797_858_100_000;
const TARGET = "504403159992812606";

// player_action_state rows as decoded from the relays (bitjita spells the enums as the game does, bitcraftsync in
// camelCase): one per layer.
const base = (type: string, recipe: number | null, ago: number) => ({
  entity_id: "1", layer: "Base", action_type: type, recipe_id: recipe, target: null, start_time: NOW - ago, duration: 1600,
});
const upper = (type: string, target: string | null, ago: number) => ({
  entity_id: "1", layer: "upperBody", action_type: type, recipe_id: 17, target, start_time: NOW - ago, duration: 349,
});

describe("what a player is doing", () => {
  it("takes the latest recent action of either layer", () => {
    const rows = [base("Craft", 411871375, 2_000), upper("None", null, 600_000)].map(actionRowOf);
    expect(currentActivity(rows, NOW)).toEqual({ kind: "craft", recipeId: 411871375 });
    const hunting = [base("None", null, 300_000), upper("attack", TARGET, 1_000)].map(actionRowOf);
    expect(currentActivity(hunting, NOW)).toEqual({ kind: "attack", target: TARGET });
  });

  it("keeps an attack on between shots, when its row says None", () => {
    const rows = [base("None", null, 300_000), upper("None", TARGET, 30_000)].map(actionRowOf);
    expect(currentActivity(rows, NOW)).toEqual({ kind: "attack", target: TARGET });
  });

  it("reads gathering, building and terraforming, and idle once the last action is old", () => {
    expect(currentActivity([actionRowOf(base("extract", 7, 1000))], NOW)).toEqual({ kind: "extract", recipeId: 7 });
    expect(currentActivity([actionRowOf(base("Build", 3, 1000))], NOW)).toEqual({ kind: "build" });
    expect(currentActivity([actionRowOf(base("terraform", 12, 1000))], NOW)).toEqual({ kind: "terraform" });
    expect(currentActivity([actionRowOf(base("Craft", 5, RECENT_MS + 1))], NOW)).toEqual({ kind: "idle" });
    expect(currentActivity([], NOW)).toEqual({ kind: "idle" });
  });

  it("reads work on what is placed, placing it, paving and prospecting", () => {
    expect(currentActivity([actionRowOf(base("InteractPlaceable", 947132914, 1000))], NOW)).toEqual({ kind: "interact", recipeId: 947132914 });
    expect(currentActivity([actionRowOf(base("interactPlaceable", 947132914, 1000))], NOW)).toEqual({ kind: "interact", recipeId: 947132914 });
    expect(currentActivity([actionRowOf(base("placePlaceable", 29103673, 1000))], NOW)).toEqual({ kind: "place", recipeId: 29103673 });
    expect(currentActivity([actionRowOf(base("PaveTile", null, 1000))], NOW)).toEqual({ kind: "pave" });
    expect(currentActivity([actionRowOf(base("prospect", null, 1000))], NOW)).toEqual({ kind: "prospect" });
    expect(currentActivity([actionRowOf(base("DeployableMove", null, 1000))], NOW)).toEqual({ kind: "idle" });
  });

  it("holds the last action over the way to the next crop, and lets it go after that", () => {
    const harvest = [base("InteractPlaceable", 7, 1_000)].map(actionRowOf);
    const step = [base("DeployableMove", null, 0)].map(actionRowOf);
    const held = heldAfter(harvest, null, NOW);
    expect(currentActivity(step, NOW, held)).toEqual({ kind: "interact", recipeId: 7 });
    // Step after step says nothing new, and does not hold it any longer.
    const later = heldAfter(step, held, NOW + 5_000);
    expect(currentActivity(step, NOW + HOLD_MS, later)).toEqual({ kind: "interact", recipeId: 7 });
    expect(currentActivity(step, NOW + HOLD_MS + 1, later)).toEqual({ kind: "idle" });
    // What they do now goes before it.
    expect(currentActivity([actionRowOf(base("Craft", 5, 0))], NOW, held)).toEqual({ kind: "craft", recipeId: 5 });
  });

  it("reads what is placed and the work on it from their rows", () => {
    const xp = [{ skill_id: 11, quantity: 13.6 }];
    expect(interactionOf({ verb_phrase: "Harvest", placeable_id: 1277967241, experience_per_progress: xp })).toEqual({ verb: "Harvest", placeableId: 1277967241, skillId: 11 });
    expect(interactionOf({ verb_phrase: "Fertilizer", placeable_id: 5, experience_per_progress: [{ skill_id: 0, quantity: 0 }] })).toEqual({ verb: "Fertilize", placeableId: 5, skillId: null });
    expect(placementOf({ input_item: { item_id: 21938971, item_type: "Item" }, level_requirements: [{ skill_id: 11, level: 100 }] })).toEqual({ item: { kind: "Item", id: 21938971 }, skillId: 11 });
    expect(placementOf({ input_item: null, level_requirements: [] })).toEqual({ item: null, skillId: null });
  });

  it("names a craft from its pattern and splits off the verb", () => {
    const things = new Map([["Cargo:1", "Ornate Animal Output"], ["Item:2", "Ornate Raw Pelt"], ["Item:3", "Ornate Cleaned Pelt"]]);
    const harvest: Craft = { pattern: "Harvest {0}", out: { kind: "Cargo", id: 1 }, in: null, skillId: 9 };
    const clean: Craft = { pattern: "Clean {1} into {0}", out: { kind: "Item", id: 3 }, in: { kind: "Item", id: 2 }, skillId: 12 };
    expect(craftName(harvest, things)).toBe("Harvest Ornate Animal Output");
    expect(craftName(clean, things)).toBe("Clean Ornate Raw Pelt into Ornate Cleaned Pelt");
    expect(craftName({ ...harvest, out: { kind: "Cargo", id: 99 } }, things)).toBeNull();
    expect(splitVerb("Harvest Ornate Animal Output")).toEqual({ label: "Harvest", detail: "Ornate Animal Output" });
    expect(splitVerb("Idle")).toEqual({ label: "Idle", detail: "" });
  });
});

describe("the skill an activity trains, and what a board shows of it", () => {
  // Skill ids: 8 Leatherworking, 9 Hunting, 2 Forestry, 15 Construction.
  const sources: SkillSources = {
    craftSkill: (id) => ({ 411871375: 9, 1877939003: 8 })[id],
    extractionSkill: (id) => ({ 7: 2 })[id],
    interactionSkill: (id) => ({ 947132914: 11 })[id],
    placementSkill: (id) => ({ 29103673: 9 })[id],
    targetSkill: (t) => (t === TARGET ? 9 : undefined),
    construction: 15,
  };
  const names = new Map([[8, "Leatherworking"], [9, "Hunting"], [2, "Forestry"], [15, "Construction"]]);
  const name = (id: number) => names.get(id);

  it("reads a craft's, a gathering's, an attack's and building's skill", () => {
    expect(activitySkill({ kind: "craft", recipeId: 411871375 }, sources)).toBe(9);
    expect(activitySkill({ kind: "craft", recipeId: 1877939003 }, sources)).toBe(8);
    expect(activitySkill({ kind: "extract", recipeId: 7 }, sources)).toBe(2);
    expect(activitySkill({ kind: "attack", target: TARGET }, sources)).toBe(9);
    expect(activitySkill({ kind: "build" }, sources)).toBe(15);
    expect(activitySkill({ kind: "terraform" }, sources)).toBe(15);
    expect(activitySkill({ kind: "pave" }, sources)).toBe(15);
    expect(activitySkill({ kind: "interact", recipeId: 947132914 }, sources)).toBe(11);
    expect(activitySkill({ kind: "place", recipeId: 29103673 }, sources)).toBe(9);
    expect(activitySkill({ kind: "prospect" }, sources)).toBeNull();
    expect(activitySkill({ kind: "idle" }, sources)).toBeNull();
    expect(activitySkill({ kind: "craft", recipeId: 5 }, sources)).toBeNull();
  });

  it("shows a skill board its own work and other work as the skill's name, muted; a Total board everything", () => {
    const clean = { label: "Clean", detail: "Ornate Raw Pelt into Ornate Cleaned Pelt", quiet: false };
    const hunt = { label: "Hunting", detail: "Distracted Jungle Terrorbird", quiet: false };
    const hunting = { total: false, skillId: 9 };
    expect(nowText(clean, 8, hunting, name)).toEqual({ label: "Leatherworking", detail: "", quiet: true });
    expect(nowText(hunt, 9, hunting, name)).toBe(hunt);
    expect(nowText(clean, 8, { total: true, skillId: null }, name)).toBe(clean);
    const idle = { label: "Idle", detail: "", quiet: true };
    expect(nowText(idle, null, hunting, name)).toBe(idle);
    expect(nowText(clean, 99, hunting, name)).toBe(clean);
  });
});
