// One region's creatures, players and resources as the relay tells them. A first answer takes the place of all before it;
// a change comes as a delete and an insert of the same id.

import type { TableUpdate } from "#relay/protocol.ts";
import { OTHERS, STRIDE, type Marks } from "./messages.ts";
import { deletesOf, insertsOf, reader, tagReader, type Shapes } from "./rows.ts";

/** To a tile, in the units of what moves and of what stands. */
export const [MOVING, STANDING] = [3000, 3];
/** The world outside, as against a building's or a cave's inside. */
export const OUTSIDE = 1;

/** Glides from where it is drawn to where it was last told to be, over the time since it was told before. */
export class Mover {
  path: number[];

  constructor(e: number, n: number, now: number) {
    this.path = [e, n, e, n, now, 0];
  }

  at(now: number): [number, number] {
    const [e0, n0, e1, n1, from, long] = this.path;
    const t = long <= 0 ? 1 : Math.min(Math.max((now - from) / long, 0), 1);
    return [e0 + (e1 - e0) * t, n0 + (n1 - n0) * t];
  }

  to(e: number, n: number, now: number) {
    const long = Math.min(Math.max(now - this.path[4], 0.05), 1.5);
    this.path = [...this.at(now), e, n, now, long];
  }
}

interface Creature {
  kind: number;
  herd: [number, number];
  mover: Mover | null;
}

/** By a cave's dimension, the place its way out leads to. */
export type Mouths = Map<number, [number, number]>;

/** How many there are of each kind, kept up as they come and go: a region holds tens of thousands. */
class Tally extends Map<number, number> {
  add(kind: number, by: 1 | -1) {
    const n = (this.get(kind) ?? 0) + by;
    if (n) this.set(kind, n);
    else this.delete(kind);
  }
}

export class RegionState {
  private readonly creatures = new Map<string, Creature>();
  private readonly players = new Map<string, Mover | null>();
  private readonly names = new Map<string, string>();
  private readonly kinds = new Map<string, number>();
  private readonly spots = new Map<string, [e: number, n: number, dimension: number]>();
  private readonly read;
  private picked: ReadonlySet<number> = new Set();
  readonly tally = { creatures: new Tally(), resources: new Tally() };
  /** What changed since it was last told. */
  readonly dirty = { creatures: false, players: false, resources: false, creatureCounts: false, resourceCounts: false };

  constructor(
    shapes: Shapes,
    private readonly clock: () => number,
    private mouths: Mouths = new Map(),
  ) {
    const of = (table: string, names: string[]) => reader(shapes[table].shape, names);
    this.read = {
      monitor: of("enemy_mob_monitor_state", ["entity_id", "herd_location"]),
      kind: tagReader(shapes.enemy_mob_monitor_state.shape, "enemy_type"),
      mobile: of("mobile_entity_state", ["entity_id", "location_x", "location_z", "dimension"]),
      signedIn: of("signed_in_player_state", ["entity_id"]),
      name: of("player_username_state", ["entity_id", "username"]),
      resource: of("resource_state", ["entity_id", "resource_id"]),
      spot: of("location_state", ["entity_id", "x", "z", "dimension"]),
    };
  }

  /** The kinds of creature whose marks are wanted. */
  pick(kinds: ReadonlySet<number>) {
    this.picked = kinds;
    this.dirty.creatures = true;
  }

  setMouths(mouths: Mouths) {
    this.mouths = mouths;
    this.dirty.resources = true;
  }

  /** What moves and what stands come on a connection each. Those still there glide on from where they are drawn. */
  first(tables: TableUpdate[], which: "moving" | "standing") {
    const { dirty } = this;
    if (which === "standing") {
      this.kinds.clear();
      this.spots.clear();
      this.tally.resources.clear();
      this.change(tables);
      dirty.resources = dirty.resourceCounts = true;
      return;
    }
    const before = new Map<string, Mover | null>([...this.players, ...[...this.creatures].map(([id, c]) => [id, c.mover] as const)]);
    for (const held of [this.creatures, this.players, this.names, this.tally.creatures]) held.clear();
    this.change(tables, before);
    dirty.creatures = dirty.creatureCounts = dirty.players = true;
  }

  /** All there are of some kinds of resource, in place of those held. */
  putKinds(kinds: number[], tables: TableUpdate[]) {
    this.dropKinds(kinds);
    this.change(tables);
  }

  dropKinds(kinds: number[]) {
    const gone = new Set(kinds);
    for (const [id, k] of this.kinds) {
      if (!gone.has(k)) continue;
      this.kinds.delete(id);
      this.spots.delete(id);
    }
    for (const k of kinds) this.tally.resources.delete(k);
    this.dirty.resources = this.dirty.resourceCounts = true;
  }

  change(tables: TableUpdate[], before?: Map<string, Mover | null>) {
    const { read, dirty } = this;
    const now = this.clock();
    /** Rows deleted and not put back by the same change. */
    const gone = (table: string, of: (row: unknown) => any[], drop: (id: string) => void) => {
      const deleted = deletesOf(tables, table);
      if (!deleted.length) return;
      const back = new Set(insertsOf(tables, table).map((row) => of(row)[0]));
      for (const row of deleted) if (!back.has(of(row)[0])) drop(of(row)[0]);
    };

    gone("enemy_mob_monitor_state", read.monitor, (id) => this.dropCreature(id));
    for (const row of insertsOf(tables, "enemy_mob_monitor_state")) {
      const [id, herd] = read.monitor(row);
      if (herd.dimension !== OUTSIDE) this.dropCreature(id);
      else this.putCreature(id, { kind: read.kind(row), herd: [herd.x / STANDING, herd.z / STANDING], mover: this.creatures.get(id)?.mover ?? null });
    }

    gone("signed_in_player_state", read.signedIn, (id) => {
      this.names.delete(id);
      if (this.players.delete(id)) dirty.players = true;
    });
    for (const row of insertsOf(tables, "signed_in_player_state")) {
      const [id] = read.signedIn(row);
      if (!this.players.has(id)) this.players.set(id, null);
    }
    for (const row of insertsOf(tables, "player_username_state")) {
      const [id, name] = read.name(row);
      this.names.set(id, name);
      dirty.players = true;
    }

    gone("mobile_entity_state", read.mobile, (id) => this.setMover(id, null));
    for (const row of insertsOf(tables, "mobile_entity_state")) {
      const [id, x, z] = read.mobile(row);
      const creature = this.creatures.get(id);
      if (!creature && !this.players.has(id)) continue;
      const [e, n] = [x / MOVING, z / MOVING];
      const mover = (creature ? creature.mover : this.players.get(id)) ?? before?.get(id);
      if (mover) mover.to(e, n, now);
      this.setMover(id, mover ?? new Mover(e, n, now));
    }

    gone("resource_state", read.resource, (id) => this.setKind(id, null));
    for (const row of insertsOf(tables, "resource_state")) this.setKind(...(read.resource(row) as [string, number]));
    gone("location_state", read.spot, (id) => {
      if (this.spots.delete(id)) dirty.resources = true;
    });
    for (const row of insertsOf(tables, "location_state")) {
      const [id, x, z, dimension] = read.spot(row);
      this.spots.set(id, [x / STANDING, z / STANDING, dimension]);
      dirty.resources = true;
    }
  }

  private putCreature(id: string, creature: Creature) {
    const old = this.creatures.get(id);
    this.creatures.set(id, creature);
    if (old?.kind === creature.kind) return;
    if (old) this.tally.creatures.add(old.kind, -1);
    this.tally.creatures.add(creature.kind, 1);
    this.dirty.creatures = this.dirty.creatureCounts = true;
  }

  private dropCreature(id: string) {
    const old = this.creatures.get(id);
    if (!old) return;
    this.creatures.delete(id);
    this.tally.creatures.add(old.kind, -1);
    this.dirty.creatures = this.dirty.creatureCounts = true;
  }

  private setMover(id: string, mover: Mover | null) {
    const creature = this.creatures.get(id);
    if (creature) {
      creature.mover = mover;
      if (this.picked.has(creature.kind)) this.dirty.creatures = true;
    } else if (this.players.has(id)) {
      this.players.set(id, mover);
      this.dirty.players = true;
    }
  }

  private setKind(id: string, kind: number | null) {
    const old = this.kinds.get(id);
    if (old === (kind ?? undefined)) return;
    if (old !== undefined) this.tally.resources.add(old, -1);
    if (kind === null) this.kinds.delete(id);
    else {
      this.kinds.set(id, kind);
      this.tally.resources.add(kind, 1);
    }
    this.dirty.resources = this.dirty.resourceCounts = true;
  }

  /** Those of the kinds picked. One without a place yet stands at its herd's. */
  creatureMarks(): Marks {
    const shown = [...this.creatures.values()].filter((c) => this.picked.has(c.kind));
    return marks(shown, (c) => c.kind, (c) => c.mover?.path ?? [...c.herd, ...c.herd, 0, 0]);
  }

  /** But for those watched, who are drawn apart. */
  playerMarks(watched: ReadonlySet<string>): Marks & { ids: string[]; names: string[] } {
    const shown = [...this.players].filter((p): p is [string, Mover] => p[1] !== null && !watched.has(p[0]));
    return { ...marks(shown, () => OTHERS, ([, m]) => m.path), ids: shown.map(([id]) => id), names: shown.map(([id]) => this.names.get(id) ?? "") };
  }

  /** Those outside, and those inside a cave at its mouth. One is shown once both its kind and its place have come. */
  resourceMarks(): { outside: Marks; caves: Marks } {
    const [outside, caves]: [number, number, number][][] = [[], []];
    for (const [id, kind] of this.kinds) {
      const spot = this.spots.get(id);
      if (!spot) continue;
      const mouth = this.mouths.get(spot[2]);
      if (spot[2] === OUTSIDE) outside.push([kind, spot[0], spot[1]]);
      else if (mouth) caves.push([kind, ...mouth]);
    }
    const standing = (list: typeof outside) => marks(list, ([kind]) => kind, ([, e, n]) => [e, n, e, n, 0, 0]);
    return { outside: standing(outside), caves: standing(caves) };
  }
}

/** Each kind's marks one after another, and where each kind's begin. */
function marks<T>(list: T[], kindOf: (t: T) => number, pathOf: (t: T) => number[]): Marks {
  const by = new Map<number, T[]>();
  for (const t of list) {
    const kind = kindOf(t);
    const same = by.get(kind);
    if (same) same.push(t);
    else by.set(kind, [t]);
  }
  const data = new Float32Array(list.length * STRIDE);
  const out: Marks = { data, runs: [] };
  let at = 0;
  for (const [kind, same] of by) {
    out.runs.push([kind, at, same.length]);
    for (const t of same) data.set(pathOf(t), at++ * STRIDE);
  }
  return out;
}
