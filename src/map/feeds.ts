// All the map hears from the relays: what moves and stands in the regions on screen, the characters watched, and what
// changes slowly and is kept for a while (places).

import { combinedInfo } from "#data/combined.ts";
import type { FeedInfo } from "#relay/feed.ts";
import type { TableUpdate } from "#relay/protocol.ts";
import { RELAYS } from "#relay/relays.ts";
import { shapesFor } from "#relay/schema.ts";
import { guessed, MOST, nextNear, planOf, type Near, type Plan } from "./limits.ts";
import type { Ask, Marks, Places, Told, Waiting, Wanted } from "./messages.ts";
import { unpacked } from "./files.ts";
import { People } from "./people.ts";
import { PLACE_QUERIES, PLACE_TABLES, readPlaces } from "./places.ts";
import { CREATURES, GLOBAL, GLOBAL_TABLES, kindsIn, ORDER_TABLES, PLAYERS, resources, resourcesIn } from "./queries.ts";
import { RegionState, type Mouths } from "./region.ts";
import { insertsOf, reader, type Shapes } from "./rows.ts";
import { Several, Socket } from "./socket.ts";
import { store, stored } from "./stored.ts";

const REGION_TABLES = [
  "enemy_mob_monitor_state",
  "mobile_entity_state",
  "signed_in_player_state",
  "player_username_state",
  "resource_state",
  "knowledge_claim_state",
  ...ORDER_TABLES,
  ...PLACE_TABLES,
];
const HOUR = 3600_000;
/** How old what is kept may get: the places of a region seen from close by, those on the claims' list, and all others; the counts. */
const AGE = { places: 6 * HOUR, listed: 24 * HOUR, elsewhere: 30 * 24 * HOUR, counts: 24 * HOUR, shapes: 7 * 24 * HOUR };
const RETRY_MS = 5000;
/** A tick this late means that the computer slept. */
const SLEPT_MS = 15_000;
/** Tiles a side of a region. */
const REGION = 2560;
/** Region 0 is no region: the kinds too many for one, round the view's middle. */
export const NEAR = 0;

interface Region {
  /** What moves there, while any of it is wanted. */
  live: Socket | null;
  state: RegionState;
  probing: boolean;
  plan: Plan;
  /** How many of a kind there are here, and when it was counted: 1 or Infinity by what was guessed, until then. */
  counts: Map<number, [number, number]>;
  guesses: Map<number, number>;
  /** A `resource_state` row's kind. */
  kindOf(row: unknown): number;
}

/** `mouths`: where the insides lead out. */
interface PlacesOf {
  places: Places;
  mouths: [number, [number, number]][];
}

interface Kept<T> {
  at: number;
  value: T;
}
const fresh = (kept: Kept<unknown> | null, age: number) => kept !== null && Date.now() - kept.at < age;

export class Feeds {
  private readonly regions = new Map<number, Region>();
  /** A connection for each region, for all but what moves there. */
  private readonly lines = new Map<number, Several>();
  private readonly infos = new Map<string, FeedInfo>();
  private readonly mouths = new Map<number, Mouths>();
  /** The regions whose places are being asked after, and how old they may be for whoever wants them newest. */
  private readonly asking = new Map<number, number>();
  private readonly shapes = { global: () => this.shapesOf(GLOBAL), region: () => this.shapesOf("region") };
  private readonly known = new Map<string, Promise<Shapes>>();
  private readonly people: People;
  private wanted: number[] = [];
  private all: number[] = [];
  private world: number[] = [];
  private close = false;
  private creatures: ReadonlySet<number> = new Set();
  private resources: Wanted[] = [];
  private others = false;
  private middle: { e: number; n: number; region: number } | null = null;
  private near: { now: Near; region: number; socket: Socket; state: RegionState; kinds: string } | null = null;
  private placesFile = "";
  private file: Promise<unknown> | null = null;
  private asleep = false;
  private tickedAt = Date.now();
  private waited = "";
  private heard = 0;

  constructor(
    private readonly clock: () => number,
    private readonly tell: (told: Told, ...give: ArrayBufferLike[]) => void,
  ) {
    this.people = new People(this.shapes, clock, tell, (key, i) => this.info(key, i));
  }

  ask(ask: Ask) {
    this.heard += 1;
    this.waited = "";
    if (ask.type === "regions") {
      this.wanted = ask.regions;
      if (ask.close !== this.close) {
        this.close = ask.close;
        for (const id of this.regions.keys()) this.move(id);
        if (this.close) for (const id of this.regions.keys()) void this.places(id, AGE.places);
      }
      void this.sync();
    } else if (ask.type === "places") {
      this.world = [...this.all];
      void this.rest(AGE.listed);
    } else if (ask.type === "middle") {
      this.middle = ask;
      this.syncNear();
    } else if (ask.type === "kinds") {
      this.creatures = new Set(ask.creatures);
      this.resources = ask.resources;
      for (const [id, r] of this.regions) {
        r.state.pick(this.creatures);
        this.move(id);
        this.plan(id);
      }
    } else if (ask.type === "others") {
      this.others = ask.shown;
      for (const id of this.regions.keys()) this.move(id);
    } else if (ask.type === "people") void this.people.watch(ask.people);
    else if (ask.type === "world") {
      this.all = ask.regions;
      this.placesFile = ask.places;
      this.world = [...ask.regions];
      void this.rest(AGE.elsewhere);
    } else if (ask.type === "orders") void this.orders(ask.region);
    else if (ask.asleep !== this.asleep) this.sleep(ask.asleep);
  }

  /** Tells what has changed since the last time. */
  tick() {
    const now = Date.now();
    if (now - this.tickedAt > SLEPT_MS) for (const socket of this.sockets()) socket.again();
    this.tickedAt = now;
    for (const [region, { state }] of [...this.regions, ...(this.near ? [[NEAR, this.near] as const] : [])]) {
      const { dirty, tally } = state;
      const marks = (layer: "creatures" | "resources" | "caves" | "players", m: Marks & { ids?: string[]; names?: string[] }) =>
        this.tell({ type: "marks", layer, region, ...m }, m.data.buffer);
      if (dirty.creatures) marks("creatures", state.creatureMarks());
      if (dirty.players) marks("players", state.playerMarks(this.people.ids));
      if (dirty.resources) {
        const { outside, caves } = state.resourceMarks();
        marks("resources", outside);
        marks("caves", caves);
      }
      if (dirty.creatureCounts) this.tell({ type: "counts", layer: "creatures", region, counts: [...tally.creatures] });
      if (dirty.resourceCounts) {
        const none = this.regions.get(region)?.plan.whole.filter((k) => !tally.resources.has(k) && this.regions.get(region)!.counts.get(k)?.[0] === 0) ?? [];
        this.tell({ type: "counts", layer: "resources", region, counts: [...tally.resources, ...none.map((k): [number, number] => [k, 0])] });
      }
      Object.assign(dirty, { creatures: false, players: false, resources: false, creatureCounts: false, resourceCounts: false });
    }
    const waiting = this.waiting();
    const text = JSON.stringify(waiting);
    if (text !== this.waited) this.tell({ type: "waiting", heard: this.heard, ...waiting });
    this.waited = text;
  }

  /** What the regions on screen have not answered yet. */
  private waiting(): Waiting {
    if (this.asleep) return { creatures: false, players: false, resources: [] };
    const regions = [...this.regions];
    const unread = this.wanted.some((id) => !this.regions.has(id));
    const moving = unread || regions.some(([, { live }]) => live?.waiting);
    const standing = new Set(unread ? this.resources.map((r) => r.id) : regions.flatMap(([id, { plan }]) => [...plan.unknown, ...this.unanswered(id)]));
    if (this.near?.socket.waiting) for (const k of this.near.kinds.split(",")) standing.add(Number(k));
    return { creatures: moving && this.creatures.size > 0, players: moving && this.others && this.close, resources: [...standing].sort((a, b) => a - b) };
  }

  /** The kinds of resource a region was asked for and has not told of. */
  private unanswered(id: number): number[] {
    const asked = this.lines.get(id)?.unanswered() ?? [];
    return asked.filter((name) => /^[\d,]+$/.test(name)).flatMap((name) => name.split(",").map(Number));
  }

  private sockets(): { again(): void }[] {
    return [...[...this.regions.values()].map((r) => r.live), ...this.lines.values(), this.near?.socket, ...this.people.sockets()].filter((s) => s != null);
  }

  private line(id: number): Several {
    const held = this.lines.get(id);
    if (held) return held;
    const line = new Several(`idc-${id}`, {
      first: (kinds, t) => this.counted(id, kinds.split(",").map(Number), t),
      change: (t) => this.regions.get(id)?.state.change(t),
      info: (i) => this.info(`line ${id}`, i),
      idle: () => {
        this.lines.delete(id);
        this.info(`line ${id}`, null);
      },
    });
    this.lines.set(id, line);
    return line;
  }

  private info(key: string, i: FeedInfo | null) {
    if (i) this.infos.set(key, i);
    else this.infos.delete(key);
    this.tell({ type: "link", info: this.infos.size ? combinedInfo(this.infos.values()) : null });
  }

  /** Every region has the same tables. They are kept for a week, as a schema is some 800 KB. */
  private shapesOf(which: string): Promise<Shapes> {
    const held = this.known.get(which);
    if (held) return held;
    const read = (async () => {
      const kept = await stored<Kept<Shapes>>(`shapes:${which}`);
      const tables = which === GLOBAL ? GLOBAL_TABLES : REGION_TABLES;
      if (fresh(kept, AGE.shapes) && tables.every((t) => kept!.value[t])) return kept!.value;
      const value = await shapesFor(which === GLOBAL ? GLOBAL : `idc-${this.wanted[0] ?? 14}`, tables);
      void store(`shapes:${which}`, { at: Date.now(), value });
      return value;
    })();
    // Without them nothing can be asked for: neither relay answers.
    read.then(
      () => this.info(`shapes ${which}`, null),
      () => {
        this.known.delete(which);
        this.info(`shapes ${which}`, { status: "offline", relay: RELAYS[0].name });
      },
    );
    this.known.set(which, read);
    return read;
  }

  private sleep(asleep: boolean) {
    this.asleep = asleep;
    if (asleep) {
      this.people.stop();
      this.closeNear();
    } else void this.people.again();
    void this.sync();
  }

  private async sync() {
    const on = this.asleep ? [] : this.wanted;
    for (const [id, r] of this.regions) {
      if (on.includes(id)) continue;
      r.live?.close();
      this.lines.get(id)?.keep(new Map());
      this.regions.delete(id);
      this.info(`region ${id}`, null);
      this.tell({ type: "gone", region: id });
    }
    let shapes: Shapes;
    try {
      shapes = await this.shapes.region();
    } catch {
      setTimeout(() => void this.sync(), RETRY_MS);
      return;
    }
    for (const id of on) {
      const kept = await stored<[number, [number, number]][]>(`counts:${id}`);
      if (this.regions.has(id) || !this.wanted.includes(id) || this.asleep) continue;
      const state = new RegionState(shapes, this.clock, this.mouths.get(id));
      state.pick(this.creatures);
      const counts = new Map((kept ?? []).filter(([, [, at]]) => Date.now() - at < AGE.counts));
      const kind = reader(shapes.resource_state.shape, ["resource_id"]);
      this.regions.set(id, { live: null, state, probing: false, plan: planOf([], () => 0), counts, guesses: new Map(), kindOf: (row) => kind(row)[0] });
      this.move(id);
      this.plan(id);
      void this.places(id, this.close ? AGE.places : AGE.elsewhere);
    }
  }

  /** Asks for what moves in a region: the creatures while some are picked, the players while they are shown. */
  private move(id: number) {
    const r = this.regions.get(id);
    if (!r) return;
    const queries = [...(this.creatures.size ? CREATURES : []), ...(this.others && this.close ? PLAYERS : [])];
    if (queries.length && r.live) r.live.ask(queries);
    else if (queries.length) {
      const { state } = r;
      r.live = new Socket(`idc-${id}`, queries, { first: (t) => state.first(t, "moving"), change: (t) => state.change(t), info: (i) => this.info(`region ${id}`, i) }, "busy");
    } else if (r.live) {
      r.live.close();
      r.live = null;
      r.state.first([], "moving");
      this.info(`region ${id}`, null);
    }
  }

  /** A kind of resource is counted before it is asked for, as some are too many by far. */
  private plan(id: number) {
    const r = this.regions.get(id);
    if (!r) return;
    const before = r.plan.whole;
    r.plan = planOf(this.resources, (k) => r.counts.get(k)?.[0]);
    this.tell({ type: "over", region: id, kinds: r.plan.over });
    const { whole, unknown } = r.plan;
    const gone = before.filter((k) => !whole.includes(k));
    if (gone.length) r.state.dropKinds(gone);
    if (whole.length) {
      const picks = new Map<string, number[]>();
      for (const k of [...whole].sort((a, b) => a - b)) {
        const by = this.resources.find((w) => w.id === k)?.group ?? String(k);
        picks.set(by, [...(picks.get(by) ?? []), k]);
      }
      // The answers come one after another: the small ones first.
      const size = (kinds: number[]) => kinds.reduce((n, k) => n + (r.guesses.get(k) ?? r.counts.get(k)?.[0] ?? 0), 0);
      const inTurn = [...picks.values()].sort((a, b) => size(a) - size(b));
      this.line(id).keep(new Map(inTurn.map((kinds) => [kinds.join(), kinds.flatMap(resources)])));
    } else this.lines.get(id)?.keep(new Map());
    if (unknown.length) void this.probe(id, unknown);
    this.syncNear();
  }

  /** A first answer says how many there are for certain. */
  private counted(id: number, kinds: number[], tables: TableUpdate[]) {
    const r = this.regions.get(id);
    if (!r) return;
    r.state.putKinds(kinds, tables);
    for (const k of kinds) {
      r.counts.set(k, [r.state.tally.resources.get(k) ?? 0, Date.now()]);
      r.guesses.delete(k);
    }
    void store(`counts:${id}`, [...r.counts]);
    const { whole } = planOf(this.resources, (k) => r.counts.get(k)?.[0]);
    if (whole.length !== r.plan.whole.length || whole.some((k) => !r.plan.whole.includes(k))) this.plan(id);
  }

  /** Guesses how many of each kind a region holds from those in one square of it. */
  private async probe(id: number, kinds: number[]) {
    const r = this.regions.get(id)!;
    if (r.probing) return;
    r.probing = true;
    const inside = this.middle?.region === id ? this.middle : { e: (((id - 1) % 5) + 0.5) * REGION, n: (Math.floor((id - 1) / 5) + 0.5) * REGION };
    const tables = await this.line(id).once(kindsIn(kinds, { e: inside.e, n: inside.n, half: 200 }));
    r.probing = false;
    const seen = new Map<number, number>();
    for (const row of insertsOf(tables, "resource_state")) seen.set(r.kindOf(row), (seen.get(r.kindOf(row)) ?? 0) + 1);
    for (const k of kinds) {
      const guess = guessed(seen.get(k) ?? 0, REGION);
      r.guesses.set(k, guess);
      // One that may fit after all is asked for, and then counted: none is told only of those.
      r.counts.set(k, [guess > 2 * MOST ? Infinity : 1, Date.now()]);
    }
    if (this.regions.get(id) === r) this.plan(id);
  }

  /** The kinds the region in the middle of the view has too many of, in a square round it. */
  private syncNear() {
    const { middle } = this;
    const kinds = (middle && !this.asleep && this.regions.get(middle.region)?.plan.over) || [];
    if (!middle || !kinds.length) return this.closeNear();
    const held = this.near;
    const now = nextNear(held?.region === middle.region ? held.now : null, middle.e, middle.n, Date.now());
    if (held && held.now.square === now.square && held.kinds === kinds.join()) {
      held.now = now;
      return;
    }
    const queries = resourcesIn(kinds, now.square);
    if (held?.region === middle.region) {
      Object.assign(held, { now, kinds: kinds.join() });
      held.socket.ask(queries);
    } else {
      this.closeNear();
      void this.openNear(middle.region, now, kinds, queries);
    }
    this.tell({ type: "near", square: now.square, kinds });
  }

  private async openNear(region: number, now: Near, kinds: number[], queries: string[]) {
    const state = new RegionState(await this.shapes.region(), this.clock);
    if (this.near) return;
    const socket = new Socket(`idc-${region}`, queries, {
      first: (t) => state.first(t, "standing"),
      change: (t) => state.change(t),
      info: (i) => this.info("square", i),
    });
    this.near = { now, region, socket, state, kinds: kinds.join() };
  }

  private closeNear() {
    if (!this.near) return;
    this.near.socket.close();
    this.near = null;
    this.info("square", null);
    this.tell({ type: "gone", region: NEAR });
    this.tell({ type: "near", square: null, kinds: [] });
  }

  /** A region's places change slowly: told as kept, and again once read when that is too old. */
  private async places(id: number, age: number) {
    const held = this.asking.get(id);
    this.asking.set(id, Math.min(age, held ?? Infinity));
    if (held !== undefined) return;
    const take = ({ places, mouths }: PlacesOf) => {
      this.mouths.set(id, new Map(mouths));
      this.regions.get(id)?.state.setMouths(this.mouths.get(id)!);
      this.tell({ type: "places", ...places });
    };
    const kept = await stored<Kept<PlacesOf>>(`places:${id}`);
    const first = kept ?? (await this.made(id));
    if (first) take(first.value);
    const wanted = this.asking.get(id)!;
    // The file has not where the insides lead out, which matters from close by.
    if (!fresh(first, wanted) || (!kept && wanted <= AGE.places)) {
      try {
        const shapes = await this.shapes.region();
        const { places, mouths } = readPlaces(id, shapes, await this.line(id).once(PLACE_QUERIES));
        if (places.places.length) {
          const value = { places, mouths: [...mouths] };
          take(value);
          void store(`places:${id}`, { at: Date.now(), value });
        }
      } catch {
        setTimeout(() => void this.places(id, wanted), RETRY_MS);
      }
    }
    this.asking.delete(id);
  }

  /** A region's places as they were when the ground was made, so that a first visit asks the relays for none. */
  private async made(id: number): Promise<Kept<PlacesOf> | null> {
    if (!this.placesFile) return null;
    this.file ??= unpacked(this.placesFile).then((bytes) => JSON.parse(new TextDecoder().decode(bytes)), () => null);
    const file = (await this.file) as { made: number; regions: Record<string, Places> } | null;
    return file?.regions[id] ? { at: file.made, value: { places: file.regions[id], mouths: [] } } : null;
  }

  /** The places of the regions not on screen, one after another. */
  private async rest(age: number) {
    const id = this.world.shift();
    if (id === undefined) return;
    await this.places(id, age);
    void this.rest(age);
  }

  private async orders(id: number) {
    const shapes = await this.shapes.region();
    const tables = await this.line(id).once(ORDER_TABLES.map((t) => `SELECT * FROM ${t}`));
    const by = new Map<string, [string, number, number]>();
    ORDER_TABLES.forEach((table, i) => {
      const claim = reader(shapes[table].shape, ["claim_entity_id"]);
      for (const row of insertsOf(tables, table)) {
        const [c] = claim(row);
        const held: [string, number, number] = by.get(c) ?? [c, 0, 0];
        held[i === 0 ? 1 : 2] += 1;
        by.set(c, held);
      }
    });
    this.tell({ type: "orders", region: id, claims: [...by.values()] });
  }
}
