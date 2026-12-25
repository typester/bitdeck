// The characters watched. idc-global knows each one's region and whether they are signed in, that region where they are.

import type { FeedInfo } from "#relay/feed.ts";
import type { TableUpdate } from "#relay/protocol.ts";
import type { Person, Told, Whereabouts } from "./messages.ts";
import { wayOut } from "./places.ts";
import { doors, fromMoving, GLOBAL, people as peopleQueries, whereabouts } from "./queries.ts";
import { Mover, OUTSIDE } from "./region.ts";
import { deletesOf, insertsOf, reader, type Shapes } from "./rows.ts";
import { Socket } from "./socket.ts";

const RETRY_MS = 5000;

/** `within`: the region and the dimension whose inside they are in. */
type Watched = Omit<Whereabouts, "path" | "inside" | "sought"> & { mover: Mover | null; within: string | null; answered: boolean };

const bare = (identity: unknown) => String(identity).toLowerCase().replace(/^0x/, "");

/** The claims a character has stood on. relay.bitcraftsync.app has the names of a state in small letters. */
export function stoodOn(shapes: Shapes, tables: TableUpdate[]): string[] | null {
  const read = reader(shapes.knowledge_claim_state.shape, ["entries"]);
  const row = insertsOf(tables, "knowledge_claim_state").at(-1);
  if (!row) return null;
  const [entries] = read(row) as [{ entity_id: string; state: string }[]];
  return entries.filter((x) => x.state.toLowerCase() === "acquired").map((x) => x.entity_id);
}

export class People {
  private people: Person[] = [];
  private readonly watched = new Map<string, Watched>();
  private global: Socket | null = null;
  private readonly near = new Map<number, Socket>();
  /** Where each inside's way out leads. */
  private readonly outs = new Map<string, [number, number]>();
  private stopped = false;

  constructor(
    private readonly shapes: { global(): Promise<Shapes>; region(): Promise<Shapes> },
    private readonly clock: () => number,
    private readonly tell: (told: Told) => void,
    private readonly info: (key: string, info: FeedInfo | null) => void,
  ) {}

  get ids(): ReadonlySet<string> {
    return new Set(this.watched.keys());
  }

  sockets(): Socket[] {
    return [...(this.global ? [this.global] : []), ...this.near.values()];
  }

  async watch(people: Person[]) {
    this.people = people;
    for (const id of this.watched.keys()) if (!people.some((p) => p.id === id)) this.watched.delete(id);
    for (const { id } of people) {
      if (!this.watched.has(id)) this.watched.set(id, { id, region: null, online: null, within: null, toward: null, mover: null, answered: false });
    }
    if (!people.length || this.stopped) return;
    let known: Shapes;
    try {
      known = await this.shapes.global();
    } catch {
      setTimeout(() => this.people === people && !this.global && void this.watch(people), RETRY_MS);
      return;
    }
    if (this.people !== people || this.stopped) return;
    if (this.global) return this.global.ask(peopleQueries(people));
    const [region, signedIn] = [reader(known.user_region_state.shape, ["identity", "region_id"]), reader(known.signed_in_player_state.shape, ["entity_id"])];
    this.global = new Socket(GLOBAL, peopleQueries(people), {
      first: (t) => this.heard(t, region, signedIn, true),
      change: (t) => this.heard(t, region, signedIn, false),
      info: (i) => this.info("people", i),
    });
  }

  /** Goes on after a stop. */
  again() {
    this.stopped = false;
    return this.watch(this.people);
  }

  stop() {
    this.stopped = true;
    this.global?.close();
    this.global = null;
    this.info("people", null);
    for (const [r, socket] of this.near) this.leave(r, socket);
  }

  private leave(region: number, socket: Socket) {
    socket.close();
    this.near.delete(region);
    this.info(`near ${region}`, null);
  }

  private heard(tables: TableUpdate[], region: (row: unknown) => any[], signedIn: (row: unknown) => any[], first: boolean) {
    const byIdentity = new Map(this.people.map((p) => [bare(p.identity), p.id]));
    for (const row of insertsOf(tables, "user_region_state")) {
      const [identity, r] = region(row);
      const w = this.watched.get(byIdentity.get(bare(identity)) ?? "");
      if (w) w.region = r;
    }
    const on = new Set(insertsOf(tables, "signed_in_player_state").map((row) => String(signedIn(row)[0])));
    const off = deletesOf(tables, "signed_in_player_state").map((row) => String(signedIn(row)[0]));
    for (const w of this.watched.values()) {
      if (on.has(w.id)) w.online = true;
      else if (first || off.includes(w.id)) w.online = false;
      // Nobody else would know where they are.
      if (first && w.region === null) w.answered = true;
      this.say(w);
    }
    void this.follow();
  }

  private say({ mover, within, answered, ...w }: Watched) {
    this.tell({ type: "person", person: { ...w, inside: within !== null, path: mover?.path ?? null, sought: !mover && !answered } });
  }

  /** A connection in each region where some of them are. */
  private async follow() {
    const known = await this.shapes.region();
    const by = new Map<number, string[]>();
    const guests = new Set(this.people.filter((p) => p.guest).map((p) => p.id));
    for (const w of this.watched.values()) if (w.region !== null && (w.online || !guests.has(w.id))) by.set(w.region, [...(by.get(w.region) ?? []), w.id]);
    for (const [r, socket] of this.near) if (!by.has(r)) this.leave(r, socket);
    if (!this.global) return;
    for (const [r, ids] of by) {
      const queries = whereabouts(ids, this.people[0]?.id);
      const socket = this.near.get(r);
      if (socket) {
        socket.ask(queries);
        continue;
      }
      const heard = (tables: TableUpdate[]) => this.seen(r, tables, known);
      const first = (tables: TableUpdate[]) => {
        heard(tables);
        for (const w of this.watched.values()) {
          if (w.region !== r || w.answered) continue;
          // Inside, their place is still asked for: where the way out leads.
          w.answered = w.within === null;
          this.say(w);
        }
      };
      this.near.set(r, new Socket(`idc-${r}`, queries, { first, change: heard, info: (i) => this.info(`near ${r}`, i) }));
    }
  }

  private seen(region: number, tables: TableUpdate[], known: Shapes) {
    const claims = stoodOn(known, tables);
    if (claims) this.tell({ type: "known", claims });
    const mobile = reader(known.mobile_entity_state.shape, ["entity_id", "location_x", "location_z", "destination_x", "destination_z", "dimension", "is_walking"]);
    for (const row of insertsOf(tables, "mobile_entity_state")) {
      const [id, x, z, toX, toZ, dimension, walking] = mobile(row);
      const w = this.watched.get(id);
      if (!w) continue;
      const outside = dimension === OUTSIDE;
      w.toward = walking && outside ? fromMoving(toX, toZ) : null;
      if (outside) {
        w.within = null;
        this.put(w, fromMoving(x, z));
      } else this.enter(w, region, dimension, known);
      this.say(w);
    }
  }

  private put(w: Watched, at: [number, number]) {
    if (w.mover) w.mover.to(...at, this.clock());
    else w.mover = new Mover(...at, this.clock());
  }

  /** In a building or a cave they are where its way out leads. */
  private enter(w: Watched, region: number, dimension: number, known: Shapes) {
    const within = `${region} ${dimension}`;
    if (w.within === within) return;
    w.within = within;
    const out = this.outs.get(within);
    if (out) return this.put(w, out);
    const first = (tables: TableUpdate[]) => {
      const found = wayOut(known, tables);
      w.answered = true;
      if (!found) return this.say(w);
      this.outs.set(within, found);
      if (w.within !== within || !this.watched.has(w.id)) return;
      this.put(w, found);
      this.say(w);
    };
    new Socket(`idc-${region}`, doors(dimension), { first }, "once");
  }
}
