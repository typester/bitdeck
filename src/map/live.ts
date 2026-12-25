// The page's end of the map's worker: what it last told, kept for the drawing and for the lists beside the map.

import { Watched } from "#lib/watched.ts";
import { links } from "#links.ts";
import { Awaited } from "./awaited.ts";
import type { Ask, Layer, Marks, Places, Square, Told, Waiting, Whereabouts } from "./messages.ts";
// In the page's own script: an open page of an older build could not find a file of its own any more.
import MapWorker from "./worker.ts?worker&inline";

/** With whose they are, for the players'. */
export type Held = Marks & { ids?: string[]; names?: string[] };

export interface Counts {
  creatures: ReadonlyMap<number, number>;
  resources: ReadonlyMap<number, number>;
  others: number;
}

export interface Orders {
  sell: number;
  buy: number;
}

/** The kinds shown only in a square round the view's middle, as the region there has too many. */
export interface NearShown {
  square: Square | null;
  kinds: number[];
}

/** Region 0 is no region but that square. */
const SQUARE = 0;
const COUNT_MS = 500;
const ORDERS_MS = 10 * 60_000;
/** The longest a mark glides after it was told of. */
const GLIDE_S = 1.5;

/** Seconds since the page began, as the worker counts them. */
export const clock = () => performance.now() / 1000;

export class MapLive {
  readonly marks: Record<Layer, Map<number, Held>> = { creatures: new Map(), resources: new Map(), caves: new Map(), players: new Map() };
  readonly counts = new Watched<Counts>({ creatures: new Map(), resources: new Map(), others: 0 });
  readonly places = new Watched<ReadonlyMap<number, Places>>(new Map());
  readonly people = new Watched<ReadonlyMap<string, Whereabouts>>(new Map());
  readonly known = new Watched<ReadonlySet<string>>(new Set());
  readonly near = new Watched<NearShown>({ square: null, kinds: [] });
  /** By region, the kinds it has too many of. */
  readonly over = new Watched<ReadonlyMap<number, number[]>>(new Map());
  readonly orders = new Watched<ReadonlyMap<string, Orders>>(new Map());
  /** What has been asked for and is not here yet. */
  readonly waiting = new Watched<Waiting>({ creatures: true, players: true, resources: [] });
  /** Null while nothing live is asked for. */
  readonly info = links.map;
  /** Until when something glides. */
  moving = 0;

  private readonly worker = new MapWorker({ name: String(performance.timeOrigin) });
  private readonly tallies = { creatures: new Map<number, [number, number][]>(), resources: new Map<number, [number, number][]>() };
  private counting = false;
  private readonly awaited = new Awaited();
  private readonly ordersAt = new Map<number, number>();

  /** `changed` is told what to draw anew: a layer's marks in a region, or else something of the rest. */
  constructor(private readonly changed: (layer: Layer | null, region: number) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<Told>) => this.told(data);
  }

  ask(ask: Ask) {
    this.worker.postMessage(ask);
    this.awaited.asked(ask);
    this.await();
  }

  /** The view has moved on, or rests where its regions are asked for. */
  move(on: boolean) {
    if (this.awaited.moved(on)) this.await();
  }

  private await() {
    const next = this.awaited.now();
    if (JSON.stringify(next) !== JSON.stringify(this.waiting.get())) this.waiting.set(next);
  }

  /** What a region's markets hold, no older than ten minutes. */
  wantOrders(region: number) {
    if (Date.now() - (this.ordersAt.get(region) ?? 0) < ORDERS_MS) return;
    this.ordersAt.set(region, Date.now());
    this.ask({ type: "orders", region });
  }

  private told(told: Told) {
    switch (told.type) {
      case "marks":
        this.marks[told.layer].set(told.region, told);
        if (told.layer === "creatures" || told.layer === "players") this.moving = clock() + GLIDE_S;
        if (told.layer === "players") this.count();
        return this.changed(told.layer, told.region);
      case "counts":
        if (told.region === SQUARE) return;
        this.tallies[told.layer].set(told.region, told.counts);
        return this.count();
      case "gone":
        for (const layer of Object.keys(this.marks) as Layer[]) if (this.marks[layer].delete(told.region)) this.changed(layer, told.region);
        this.tallies.creatures.delete(told.region);
        this.tallies.resources.delete(told.region);
        this.over.set(new Map([...this.over.get()].filter(([r]) => r !== told.region)));
        return this.count();
      case "over":
        return this.over.set(new Map(this.over.get()).set(told.region, told.kinds));
      case "near":
        this.near.set({ square: told.square, kinds: told.kinds });
        return this.changed(null, 0);
      case "places":
        this.places.set(new Map(this.places.get()).set(told.region, told));
        return this.changed(null, told.region);
      case "person":
        this.people.set(new Map(this.people.get()).set(told.person.id, told.person));
        this.moving = clock() + GLIDE_S;
        return this.changed(null, 0);
      case "waiting":
        this.awaited.told(told, told.heard);
        // What has come is counted first: until then its number would be a wrong one.
        return this.count();
      case "known":
        this.known.set(new Set(told.claims));
        return this.changed(null, 0);
      case "orders":
        return this.orders.set(new Map([...this.orders.get(), ...told.claims.map(([claim, sell, buy]) => [claim, { sell, buy }] as const)]));
      case "link":
        return this.info.set(told.info);
    }
  }

  /** Twice a second at most: the lists need no more. */
  private count() {
    if (this.counting) return;
    this.counting = true;
    setTimeout(() => {
      this.counting = false;
      const sum = (by: Map<number, [number, number][]>) => {
        const all = new Map<number, number>();
        for (const counts of by.values()) for (const [kind, n] of counts) all.set(kind, (all.get(kind) ?? 0) + n);
        return all;
      };
      const players = [...this.marks.players.values()];
      const run = (kind: number) => players.reduce((n, m) => n + (m.runs.find((r) => r[0] === kind)?.[2] ?? 0), 0);
      this.counts.set({ creatures: sum(this.tallies.creatures), resources: sum(this.tallies.resources), others: run(0) });
      this.await();
    }, COUNT_MS);
  }
}
