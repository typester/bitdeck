// The race: boards side by side, each ranking its players by a skill, Total XP or Total level. Every player is followed
// once however many boards hold them, live in the region their character is in: idc-global tells the region
// (user_region_state by account identity), and a feed for each region module holds those players' skills, actions and
// sign-in. XP an hour comes from what each gained while the page was open.

import { combinedInfo } from "#data/combined.ts";
import { lookUp, type FoundPlayer } from "#data/players.ts";
import { links } from "#links.ts";
import { me } from "#me.ts";
import { page, remember } from "#page.ts";
import { Feed, type FeedEvent, type FeedInfo } from "#relay/feed.ts";
import { query } from "#relay/oneshot.ts";
import { shapesFor, type Row, type Shape } from "#relay/schema.ts";
import { getSettings, updateSettings } from "#settings.ts";
import {
  activitySkill,
  actionRowOf,
  currentActivity,
  heldAfter,
  nowText,
  splitVerb,
  type ActionRow,
  type Activity,
  type ActivityText,
  type Held,
} from "./activity.ts";
import {
  addBoard,
  addPlayerTo,
  allPlayers,
  decodeSelection,
  encodeSelection,
  moveBoard,
  removeBoard,
  removePlayerFrom,
  searchOf,
  selectionOf,
  setBoardSkill,
  type Selection,
} from "./address.ts";
import { craftName, Descs, GLOBAL_MODULE, thingKey, type Skill } from "./descs.ts";
import { boardKind, levelProgress, rank, unrankedOf, type BoardRow, type BoardView, type Lookup } from "./ranking.ts";
import { DEFAULT_WINDOW, XpTracker, type WindowMinutes } from "./rate.ts";
import { countedSkills, totalLevel, totalXp } from "./totals.ts";

const REGION_TABLES = ["experience_state", "player_action_state", "signed_in_player_state", "enemy_state"];
const TICK_MS = 1000;
const LOOKUP_RETRY_MS = 15_000;
const TARGETS_KEPT = 500;

interface Entry {
  key: string;
  input: string;
  lookup: Lookup;
  found: FoundPlayer | null;
  module: string | null;
  stacks: Map<number, number> | null;
  actions: ActionRow[];
  held: Held | null;
  online: boolean | null;
  tracker: XpTracker;
}

export interface Snapshot {
  selection: Selection;
  skills: Skill[];
  boards: BoardView[];
  /** Different players on the page. */
  players: number;
  info: FeedInfo;
}

const sameIdentity = (a: string, b: string) => a.toLowerCase().replace(/^0x/, "") === b.toLowerCase().replace(/^0x/, "");

function stacksOf(row: Row): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of (row.experience_stacks as { skill_id: number; quantity: number }[]) ?? []) {
    out.set(Number(s.skill_id), Number(s.quantity));
  }
  return out;
}

function rowsFor(tables: Map<string, Map<string, Row>>, table: string, entityId: string): Row[] {
  return [...(tables.get(table)?.values() ?? [])].filter((r) => String(r.entity_id) === entityId);
}

interface Doing {
  text: ActivityText;
  skillId: number | null;
}

/** The boards last shown in this browser, or one with the visitor's own character on it. */
function lastSelection(): Selection {
  const { selection } = getSettings();
  const mine = me.get()?.name;
  return (selection ? decodeSelection(selection) : null) ?? { boards: [{ skill: null, players: mine ? [mine] : [] }], windowMin: DEFAULT_WINDOW };
}

export class Race {
  private selection: Selection;
  private boardIds: number[];
  private nextBoardId = 1;
  private entries = new Map<string, Entry>();
  private descs: Descs;
  private globalFeed: Feed | null = null;
  private feeds = new Map<string, Feed>();
  private infos = new Map<string, FeedInfo>();
  private enemyTypes = new Map<string, number | null>();
  private wantedTargets = new Map<string, Set<string>>();
  private targetTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private snap: Snapshot;
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.selection = (page.get() === "race" ? selectionOf(location.search) : null) ?? lastSelection();
    this.boardIds = this.selection.boards.map(() => this.nextBoardId++);
    this.descs = new Descs(() => this.schedule());
    // Not at once: it is made while a page is being drawn.
    queueMicrotask(() => this.persist());
    this.syncEntries();
    this.snap = this.build(Date.now());
    setInterval(() => this.tick(), TICK_MS);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snap;

  setWindow(windowMin: WindowMinutes) {
    this.update({ ...this.selection, windowMin });
  }

  setSkill(index: number, skill: number) {
    this.update(setBoardSkill(this.selection, index, skill));
  }

  addBoard() {
    const next = addBoard(this.selection);
    if (!next) return;
    this.boardIds.push(this.nextBoardId++);
    this.update(next);
  }

  removeBoard(index: number) {
    this.boardIds.splice(index, 1);
    if (!this.boardIds.length) this.boardIds.push(this.nextBoardId++);
    this.update(removeBoard(this.selection, index));
  }

  /** Puts a board where another is, those between making room. */
  moveBoard(from: number, to: number) {
    this.boardIds.splice(to, 0, ...this.boardIds.splice(from, 1));
    this.update(moveBoard(this.selection, from, to));
  }

  /** Adds a player to a board; false when the name is not a name, already there, or one too many for the page. */
  addPlayer(index: number, raw: string): boolean {
    const next = addPlayerTo(this.selection, index, raw);
    if (!next) return false;
    this.update(next);
    return true;
  }

  removePlayer(index: number, key: string) {
    this.update(removePlayerFrom(this.selection, index, key));
  }

  private update(selection: Selection) {
    this.selection = selection;
    this.persist();
    this.syncEntries();
    this.schedule();
  }

  private persist() {
    updateSettings({ selection: encodeSelection(this.selection) || undefined });
    remember("race", searchOf(this.selection));
  }

  /** One entry for each different player on the boards. */
  private syncEntries() {
    const wanted = allPlayers(this.selection.boards);
    const keys = new Set(wanted.map((n) => n.toLowerCase()));
    let removed = false;
    for (const key of [...this.entries.keys()]) {
      if (keys.has(key)) continue;
      this.entries.delete(key);
      removed = true;
    }
    for (const name of wanted) if (!this.entries.has(name.toLowerCase())) this.addEntry(name);
    if (removed) {
      this.syncGlobal();
      this.syncRegions();
    }
  }

  private addEntry(name: string) {
    const entry: Entry = {
      key: name.toLowerCase(),
      input: name,
      lookup: "looking",
      found: null,
      module: null,
      stacks: null,
      actions: [],
      held: null,
      online: null,
      tracker: new XpTracker(),
    };
    this.entries.set(entry.key, entry);
    this.lookUp(entry);
  }

  private isCurrent(entry: Entry) {
    return this.entries.get(entry.key) === entry;
  }

  private lookUp(entry: Entry) {
    entry.lookup = "looking";
    lookUp(entry.input).then(
      (found) => {
        if (!this.isCurrent(entry)) return;
        entry.found = found;
        entry.lookup = found ? "found" : "missing";
        if (found) this.syncGlobal();
        this.schedule();
      },
      () => {
        if (!this.isCurrent(entry)) return;
        entry.lookup = "failed";
        this.schedule();
        setTimeout(() => {
          if (this.isCurrent(entry) && entry.lookup === "failed") this.lookUp(entry);
        }, LOOKUP_RETRY_MS);
      },
    );
  }

  private syncGlobal() {
    const identities = [...new Set([...this.entries.values()].flatMap((e) => (e.found ? [e.found.identity] : [])))];
    if (!identities.length) {
      this.globalFeed?.close();
      this.globalFeed = null;
      this.infos.delete("global");
      return;
    }
    this.globalFeed ??= new Feed(
      GLOBAL_MODULE,
      ["user_region_state"],
      (e) => this.onGlobal(e),
      (info) => {
        this.infos.set("global", info);
        this.schedule();
      },
    );
    this.globalFeed.setQueries(identities.map((id) => `SELECT * FROM user_region_state WHERE identity = ${id}`));
  }

  private onGlobal(e: FeedEvent) {
    const rows = [...(e.tables.get("user_region_state")?.values() ?? [])];
    for (const entry of this.entries.values()) {
      if (!entry.found) continue;
      const row = rows.find((r) => sameIdentity(String(r.identity), entry.found!.identity));
      if (row) entry.module = `idc-${row.region_id}`;
    }
    this.syncRegions();
    this.schedule();
  }

  private syncRegions() {
    const byModule = new Map<string, Entry[]>();
    for (const e of this.entries.values()) {
      if (!e.found || !e.module) continue;
      byModule.set(e.module, [...(byModule.get(e.module) ?? []), e]);
    }
    for (const [module, feed] of this.feeds) {
      if (byModule.has(module)) continue;
      feed.close();
      this.feeds.delete(module);
      this.infos.delete(module);
    }
    for (const [module, players] of byModule) {
      let feed = this.feeds.get(module);
      if (!feed) {
        feed = new Feed(
          module,
          REGION_TABLES,
          (e) => this.onRegion(module, e),
          (info) => {
            this.infos.set(module, info);
            this.schedule();
          },
        );
        this.feeds.set(module, feed);
      }
      feed.setQueries(
        players.flatMap((p) => {
          const id = p.found!.entityId;
          return [
            `SELECT * FROM experience_state WHERE entity_id = ${id}`,
            `SELECT * FROM player_action_state WHERE entity_id = ${id}`,
            `SELECT * FROM signed_in_player_state WHERE entity_id = ${id}`,
          ];
        }),
      );
    }
  }

  private onRegion(module: string, e: FeedEvent) {
    const now = Date.now();
    for (const entry of this.entries.values()) {
      if (entry.module !== module || !entry.found) continue;
      const id = entry.found.entityId;
      const exp = rowsFor(e.tables, "experience_state", id)[0];
      if (!exp) continue;
      const stacks = stacksOf(exp);
      entry.tracker.observe(stacks, now, e.initial);
      entry.stacks = stacks;
      entry.held = heldAfter(entry.actions, entry.held, now);
      entry.actions = rowsFor(e.tables, "player_action_state", id).map(actionRowOf);
      entry.online = rowsFor(e.tables, "signed_in_player_state", id).length > 0;
    }
    this.schedule();
  }

  private tick() {
    const now = Date.now();
    for (const entry of this.entries.values()) {
      if (entry.module && this.infos.get(entry.module)?.status === "live" && entry.stacks) entry.tracker.confirm(now);
    }
    if (this.entries.size) this.schedule();
  }

  private wantTarget(module: string, target: string) {
    const set = this.wantedTargets.get(module) ?? new Set();
    set.add(target);
    this.wantedTargets.set(module, set);
    this.targetTimer ??= setTimeout(() => void this.readTargets(), 200);
  }

  /** The enemy type of each attack's target, read once (enemy_state keeps the type as its enum's variant). */
  private async readTargets() {
    this.targetTimer = null;
    const wanted = this.wantedTargets;
    this.wantedTargets = new Map();
    for (const [module, targets] of wanted) {
      const ids = [...targets].filter((t) => !this.enemyTypes.has(t));
      if (!ids.length) continue;
      try {
        const shapes = await shapesFor(module, REGION_TABLES);
        const rows = await query(module, REGION_TABLES, ids.map((t) => `SELECT * FROM enemy_state WHERE entity_id = ${t}`));
        const column = ((shapes.enemy_state?.shape as { p?: [string, Shape][] }).p ?? []).find(([n]) => n === "enemy_type")?.[1];
        const variants = column && typeof column === "object" && "s" in column ? column.s.map(([n]) => n.toLowerCase()) : [];
        for (const t of ids) {
          const row = rows.get("enemy_state")?.find((r) => String(r.entity_id) === t);
          const index = row ? variants.indexOf(String(row.enemy_type).toLowerCase()) : -1;
          this.enemyTypes.set(t, index >= 0 ? index : null);
        }
      } catch {
        // Asked again when the row is next drawn.
      }
    }
    while (this.enemyTypes.size > TARGETS_KEPT) this.enemyTypes.delete(this.enemyTypes.keys().next().value!);
    this.schedule();
  }

  private skillIdNamed(name: string): number | null {
    for (const s of this.descs.skills.values()) if (s.name === name) return s.id;
    return null;
  }

  /** What a player is doing and the skill it trains. */
  private doing(entry: Entry, activity: Activity): Doing {
    const d = this.descs;
    const enemyOf = (target: string) => {
      const type = this.enemyTypes.get(target);
      return type == null ? undefined : d.enemies.get(type);
    };
    const skillId = activitySkill(activity, {
      craftSkill: (id) => d.crafts.get(id)?.skillId,
      extractionSkill: (id) => d.extractions.get(id)?.skillId,
      interactionSkill: (id) => d.interactions.get(id)?.skillId,
      placementSkill: (id) => d.placements.get(id)?.skillId,
      targetSkill: (t) => enemyOf(t)?.skillId,
      construction: this.skillIdNamed("Construction"),
    });
    const shown = (label: string, detail = ""): Doing => ({ text: { label, detail, quiet: false }, skillId });
    switch (activity.kind) {
      case "idle":
        return { text: { label: "Idle", detail: "", quiet: true }, skillId: null };
      case "build":
        return shown("Building");
      case "terraform":
        return shown("Terraforming");
      case "pave":
        return shown("Paving");
      case "prospect":
        return shown("Prospecting");
      case "interact": {
        const i = d.interactions.get(activity.recipeId);
        if (!i) {
          if (entry.module) d.wantInteraction(entry.module, activity.recipeId);
          return shown("Working");
        }
        return shown(i.verb, d.placeables.get(i.placeableId) ?? "");
      }
      case "place": {
        const p = d.placements.get(activity.recipeId);
        if (!p && entry.module) d.wantPlacement(entry.module, activity.recipeId);
        return shown("Placing", p?.item ? (d.things.get(thingKey(p.item)) ?? "") : "");
      }
      case "craft": {
        const craft = d.crafts.get(activity.recipeId);
        if (!craft) {
          d.wantCraft(activity.recipeId);
          return shown("Crafting");
        }
        const name = craftName(craft, d.things);
        if (!name) return shown("Crafting");
        const { label, detail } = splitVerb(name);
        return shown(label, detail);
      }
      case "extract": {
        const e = d.extractions.get(activity.recipeId);
        if (!e) {
          d.wantExtraction(activity.recipeId);
          return shown("Gathering");
        }
        const skill = e.skillId !== null ? d.skills.get(e.skillId)?.name : undefined;
        return shown(skill ?? "Gathering", d.resources.get(e.resourceId) ?? "");
      }
      case "attack": {
        if (!this.enemyTypes.has(activity.target)) {
          if (entry.module) this.wantTarget(entry.module, activity.target);
          return shown("Attacking");
        }
        const enemy = enemyOf(activity.target);
        if (!enemy) return shown("Attacking");
        return shown(enemy.huntable ? "Hunting" : "Combat", enemy.name);
      }
    }
  }

  private schedule() {
    if (this.rebuildTimer) return;
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = null;
      this.snap = this.build(Date.now());
      links.race.set(this.entries.size ? this.snap.info : null);
      this.listeners.forEach((l) => l());
    }, 60);
  }

  private build(now: number): Snapshot {
    const skills = [...this.descs.skills.values()].sort((a, b) => a.id - b.id);
    const counted = countedSkills(skills.map((s) => s.id));
    const windowMs = this.selection.windowMin * 60_000;
    const skillName = (id: number) => this.descs.skills.get(id)?.name;

    const doings = new Map<string, Doing>();
    for (const e of this.entries.values()) {
      if (!e.found || !e.stacks) continue;
      doings.set(
        e.key,
        e.online === false
          ? { text: { label: "Offline", detail: "", quiet: true }, skillId: null }
          : this.doing(e, currentActivity(e.actions, now, e.held)),
      );
    }

    const boards = this.selection.boards.map((sel, i): BoardView => {
      const { kind, skillId, title } = boardKind(sel.skill, skills);
      const entries = sel.players.flatMap((name) => {
        const e = this.entries.get(name.toLowerCase());
        return e ? [e] : [];
      });
      const chips = entries.map((e) => ({ key: e.key, name: e.found?.name ?? e.input, lookup: e.lookup }));
      const total = kind === "total-xp" || kind === "total-level";
      const ready = kind !== null && (!total || counted.length > 0);
      const loaded = entries.filter((e) => e.found && e.stacks);
      const rows: BoardRow[] = !ready
        ? []
        : rank(
            loaded.map((e) => {
              const stacks = e.stacks!;
              let level: number, pct: number | null, xp: number;
              if (total) {
                xp = totalXp(stacks, counted);
                level = totalLevel(stacks, counted);
                pct = null;
              } else {
                xp = stacks.get(skillId!) ?? 0;
                ({ level, pct } = levelProgress(xp));
              }
              const rate = total ? e.tracker.rateOf(counted, windowMs, now) : e.tracker.rate(skillId!, windowMs, now);
              const doing = doings.get(e.key);
              return {
                key: e.key,
                name: e.found!.name,
                online: e.online,
                level,
                pct,
                xp,
                perHour: rate.perHour,
                measuring: rate.measuring,
                activity: doing ? nowText(doing.text, doing.skillId, { total, skillId }, skillName) : null,
              };
            }),
            kind === "total-level" ? "level" : "xp",
          );
      return {
        id: this.boardIds[i],
        skill: sel.skill,
        kind,
        title,
        chips,
        rows,
        unranked: unrankedOf(chips, new Set(rows.map((r) => r.key)), kind !== null),
      };
    });

    return {
      selection: this.selection,
      skills,
      boards,
      players: this.entries.size,
      info: combinedInfo(this.infos.values()),
    };
  }
}

let race: Race | null = null;

export function getRace(): Race {
  race ??= new Race();
  return race;
}
