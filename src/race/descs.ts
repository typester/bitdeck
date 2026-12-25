// The game's static rows the page names things with, read from idc-global as they come up and kept in localStorage
// for a week: the skills, crafting and gathering recipes, item, cargo and resource names, and the enemies. What is
// placed and the work on it, crops above all, only the regions' modules have.

import { query } from "#relay/oneshot.ts";
import type { Row } from "#relay/schema.ts";

export const GLOBAL_MODULE = "idc-global";
export const GLOBAL_TABLES = [
  "skill_desc",
  "crafting_recipe_desc",
  "extraction_recipe_desc",
  "item_desc",
  "cargo_desc",
  "resource_desc",
  "enemy_desc",
  "player_username_state",
  "player_lowercase_username_state",
  "user_state",
  "user_region_state",
];

const PLACED_TABLES = ["placeable_interaction_desc", "placeable_placement_desc", "placeable_desc"];

export interface Skill {
  id: number;
  name: string;
}

export type ThingKind = "Item" | "Cargo";

export interface ThingRef {
  kind: ThingKind;
  id: number;
}

export interface Craft {
  /** The game's name pattern: {0} is the first output, {1} the first input ("Harvest {0}"). */
  pattern: string;
  out: ThingRef | null;
  in: ThingRef | null;
  skillId: number | null;
}

export interface Extraction {
  resourceId: number;
  skillId: number | null;
}

/** Work on something placed: the game's word for it ("Harvest") and what it is done to. */
export interface Interaction {
  verb: string;
  placeableId: number;
  skillId: number | null;
}

/** Placing something: the item it takes (seeds, a lure) and the skill it asks for. */
export interface Placement {
  item: ThingRef | null;
  skillId: number | null;
}

export interface Enemy {
  name: string;
  huntable: boolean;
  /** The skill its damage trains. */
  skillId: number | null;
}

const STORE_KEY = "descs:v3";
const KEEP_MS = 7 * 86_400_000;
const RETRY_MISS_MS = 3_600_000;

export const thingKey = (t: ThingRef) => `${t.kind}:${t.id}`;

const kindOf = (v: unknown): ThingKind => (String(v).toLowerCase() === "cargo" ? "Cargo" : "Item");

type Stack = { item_id: number; item_type: unknown };
type Xp = { skill_id: number; quantity: number };

export function craftOf(r: Row): Craft {
  const out = ((r.crafted_item_stacks as Stack[]) ?? [])[0];
  const input = ((r.consumed_item_stacks as Stack[]) ?? [])[0];
  return {
    pattern: String(r.name ?? ""),
    out: out ? { kind: kindOf(out.item_type), id: Number(out.item_id) } : null,
    in: input ? { kind: kindOf(input.item_type), id: Number(input.item_id) } : null,
    skillId: ((r.experience_per_progress as Xp[]) ?? [])[0]?.skill_id ?? null,
  };
}

export function extractionOf(r: Row): Extraction {
  return {
    resourceId: Number(r.resource_id),
    skillId: ((r.experience_per_progress as Xp[]) ?? [])[0]?.skill_id ?? null,
  };
}

export function interactionOf(r: Row): Interaction {
  const verb = String(r.verb_phrase ?? "");
  return {
    // The one verb of the game's that is none.
    verb: verb === "Fertilizer" ? "Fertilize" : verb,
    placeableId: Number(r.placeable_id),
    skillId: ((r.experience_per_progress as Xp[]) ?? [])[0]?.skill_id || null,
  };
}

export function placementOf(r: Row): Placement {
  const item = r.input_item as Stack | null;
  return {
    item: item ? { kind: kindOf(item.item_type), id: Number(item.item_id) } : null,
    skillId: ((r.level_requirements as Xp[]) ?? [])[0]?.skill_id || null,
  };
}

/** A craft's name as the game shows it, or null while a name in it is not known yet. */
export function craftName(craft: Craft, things: Map<string, string>): string | null {
  let name = craft.pattern;
  if (name.includes("{0}")) {
    const out = craft.out && things.get(thingKey(craft.out));
    if (!out) return null;
    name = name.replace("{0}", out);
  }
  if (name.includes("{1}")) {
    const input = craft.in && things.get(thingKey(craft.in));
    if (!input) return null;
    name = name.replace("{1}", input);
  }
  return name.trim();
}

interface Wanted {
  crafts: Set<number>;
  extractions: Set<number>;
  things: Set<string>;
  resources: Set<number>;
  interactions: Set<number>;
  placements: Set<number>;
  placeables: Set<number>;
}

const emptyWanted = (): Wanted => ({
  crafts: new Set(),
  extractions: new Set(),
  things: new Set(),
  resources: new Set(),
  interactions: new Set(),
  placements: new Set(),
  placeables: new Set(),
});

export class Descs {
  skills = new Map<number, Skill>();
  crafts = new Map<number, Craft>();
  extractions = new Map<number, Extraction>();
  things = new Map<string, string>();
  resources = new Map<number, string>();
  enemies = new Map<number, Enemy>();
  interactions = new Map<number, Interaction>();
  placements = new Map<number, Placement>();
  placeables = new Map<number, string>();

  /** The region asked for what is placed: they all have the same. */
  private region: string | null = null;
  private wanted = emptyWanted();
  private missed = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private savedAt = Date.now();

  constructor(private readonly onChange: () => void) {
    this.load();
    if (!this.skills.size || !this.enemies.size) this.schedule();
  }

  private load() {
    try {
      localStorage.removeItem("descs:v1");
      localStorage.removeItem("descs:v2");
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
      if (!saved || Date.now() - saved.at > KEEP_MS) return;
      this.savedAt = saved.at;
      this.skills = new Map((saved.skills as Skill[]).map((s) => [s.id, s]));
      this.crafts = new Map(saved.crafts);
      this.extractions = new Map(saved.extractions);
      this.things = new Map(saved.things);
      this.resources = new Map(saved.resources);
      this.enemies = new Map(saved.enemies);
      this.interactions = new Map(saved.interactions);
      this.placements = new Map(saved.placements);
      this.placeables = new Map(saved.placeables);
    } catch {
      // A broken copy is read again from the relays.
    }
  }

  private save() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          at: this.savedAt,
          skills: [...this.skills.values()],
          crafts: [...this.crafts],
          extractions: [...this.extractions],
          things: [...this.things],
          resources: [...this.resources],
          enemies: [...this.enemies],
          interactions: [...this.interactions],
          placements: [...this.placements],
          placeables: [...this.placeables],
        }),
      );
    } catch {
      // Storage full or blocked: the page reads again next time.
    }
  }

  private missedRecently(key: string) {
    const at = this.missed.get(key);
    return at !== undefined && Date.now() - at < RETRY_MISS_MS;
  }

  private want<K>(set: Set<K>, held: Map<K, unknown>, ids: Iterable<K>, prefix: string) {
    let added = false;
    for (const id of ids) {
      if (held.has(id) || set.has(id) || this.missedRecently(`${prefix}:${id}`)) continue;
      set.add(id);
      added = true;
    }
    if (added) this.schedule();
  }

  wantCraft(id: number) {
    this.want(this.wanted.crafts, this.crafts, [id], "craft");
  }
  wantExtraction(id: number) {
    this.want(this.wanted.extractions, this.extractions, [id], "extraction");
  }
  wantInteraction(module: string, id: number) {
    this.region = module;
    this.want(this.wanted.interactions, this.interactions, [id], "interaction");
  }
  wantPlacement(module: string, id: number) {
    this.region = module;
    this.want(this.wanted.placements, this.placements, [id], "placement");
  }
  private wantPlaceables(ids: Iterable<number>) {
    this.want(this.wanted.placeables, this.placeables, ids, "placeable");
  }
  private wantThings(keys: Iterable<string>) {
    this.want(this.wanted.things, this.things, keys, "thing");
  }
  private wantResources(ids: Iterable<number>) {
    this.want(this.wanted.resources, this.resources, ids, "resource");
  }

  private schedule() {
    if (this.timer || this.busy) return;
    this.timer = setTimeout(() => void this.flush(), 120);
  }

  private async flush() {
    this.timer = null;
    const w = this.wanted;
    this.wanted = emptyWanted();
    const queries: string[] = [];
    if (!this.skills.size) queries.push("SELECT * FROM skill_desc");
    if (!this.enemies.size) queries.push("SELECT * FROM enemy_desc");
    for (const id of w.crafts) queries.push(`SELECT * FROM crafting_recipe_desc WHERE id = ${id}`);
    for (const id of w.extractions) queries.push(`SELECT * FROM extraction_recipe_desc WHERE id = ${id}`);
    for (const key of w.things) {
      const [kind, id] = key.split(":");
      queries.push(`SELECT * FROM ${kind === "Cargo" ? "cargo_desc" : "item_desc"} WHERE id = ${Number(id)}`);
    }
    for (const id of w.resources) queries.push(`SELECT * FROM resource_desc WHERE id = ${id}`);
    const placed = [
      ...[...w.interactions].map((id) => `SELECT * FROM placeable_interaction_desc WHERE id = ${id}`),
      ...[...w.placements].map((id) => `SELECT * FROM placeable_placement_desc WHERE id = ${id}`),
      ...[...w.placeables].map((id) => `SELECT * FROM placeable_desc WHERE id = ${id}`),
    ];
    if (!queries.length && !placed.length) return;

    this.busy = true;
    let rows: Map<string, Row[]>;
    try {
      const [ours, theirs] = await Promise.all([
        queries.length ? query(GLOBAL_MODULE, GLOBAL_TABLES, queries) : null,
        placed.length && this.region ? query(this.region, PLACED_TABLES, placed) : null,
      ]);
      rows = new Map([...(ours ?? []), ...(theirs ?? [])]);
    } catch {
      // Both relays failed: ask again shortly.
      this.busy = false;
      w.crafts.forEach((id) => this.wanted.crafts.add(id));
      w.extractions.forEach((id) => this.wanted.extractions.add(id));
      w.things.forEach((k) => this.wanted.things.add(k));
      w.resources.forEach((id) => this.wanted.resources.add(id));
      w.interactions.forEach((id) => this.wanted.interactions.add(id));
      w.placements.forEach((id) => this.wanted.placements.add(id));
      w.placeables.forEach((id) => this.wanted.placeables.add(id));
      this.timer = setTimeout(() => void this.flush(), 10_000);
      return;
    }
    this.busy = false;
    const now = Date.now();

    for (const r of rows.get("skill_desc") ?? []) {
      const name = String(r.name);
      if (name === "ANY") continue;
      this.skills.set(Number(r.id), { id: Number(r.id), name });
    }
    for (const r of rows.get("enemy_desc") ?? []) {
      this.enemies.set(Number(r.enemy_type), {
        name: String(r.name),
        huntable: Boolean(r.huntable),
        skillId: ((r.experience_per_damage_dealt as Xp[]) ?? [])[0]?.skill_id ?? null,
      });
    }

    const names: string[] = [];
    for (const r of rows.get("crafting_recipe_desc") ?? []) {
      const craft = craftOf(r);
      this.crafts.set(Number(r.id), craft);
      if (craft.out) names.push(thingKey(craft.out));
      if (craft.in) names.push(thingKey(craft.in));
    }
    for (const id of w.crafts) if (!this.crafts.has(id)) this.missed.set(`craft:${id}`, now);

    const resources: number[] = [];
    for (const r of rows.get("extraction_recipe_desc") ?? []) {
      const e = extractionOf(r);
      this.extractions.set(Number(r.id), e);
      resources.push(e.resourceId);
    }
    for (const id of w.extractions) if (!this.extractions.has(id)) this.missed.set(`extraction:${id}`, now);

    const placeables: number[] = [];
    for (const r of rows.get("placeable_interaction_desc") ?? []) {
      const i = interactionOf(r);
      this.interactions.set(Number(r.id), i);
      placeables.push(i.placeableId);
    }
    for (const id of w.interactions) if (!this.interactions.has(id)) this.missed.set(`interaction:${id}`, now);

    for (const r of rows.get("placeable_placement_desc") ?? []) {
      const p = placementOf(r);
      this.placements.set(Number(r.id), p);
      if (p.item) names.push(thingKey(p.item));
    }
    for (const id of w.placements) if (!this.placements.has(id)) this.missed.set(`placement:${id}`, now);

    for (const r of rows.get("placeable_desc") ?? []) this.placeables.set(Number(r.id), String(r.name));
    for (const id of w.placeables) if (!this.placeables.has(id)) this.missed.set(`placeable:${id}`, now);

    for (const [table, kind] of [["item_desc", "Item"], ["cargo_desc", "Cargo"]] as const) {
      for (const r of rows.get(table) ?? []) this.things.set(thingKey({ kind, id: Number(r.id) }), String(r.name));
    }
    for (const k of w.things) if (!this.things.has(k)) this.missed.set(`thing:${k}`, now);

    for (const r of rows.get("resource_desc") ?? []) this.resources.set(Number(r.id), String(r.name));
    for (const id of w.resources) if (!this.resources.has(id)) this.missed.set(`resource:${id}`, now);

    this.save();
    this.wantThings(names);
    this.wantResources(resources);
    this.wantPlaceables(placeables);
    this.onChange();
  }
}
