// The voyage planned: where to, from where, in what, and the way there, kept up as the character moves.

import { Watched } from "#lib/watched.ts";
import { me } from "#me.ts";
import { ownKey } from "#own.ts";
import type { Place, PlannerAsk, PlannerTold, Way } from "./messages.ts";
import { readBoats, readSailor, type BoatKind, type Sailor } from "./sailor.ts";
import PlannerWorker from "./worker.ts?worker";

export interface End {
  e: number;
  n: number;
  name: string;
}

export interface Voyage {
  to: End;
  /** Null: from wherever the character is. */
  from: End | null;
  /** Null while none is worked out yet, "none" where there is none. */
  way: Way | "none" | null;
  /** The way is the one before: with what was chosen since, another is on its way. */
  old?: boolean;
  /** Nobody asked to see it: the map stays where it looks, and a page opened again does not go on with it. */
  quiet?: boolean;
}

interface Chosen {
  /** The boat's kind; null for the best the character has. */
  boat: number | null;
  /** For who has no character here. */
  level: number;
}

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const [KEY, VOYAGE_KEY] = [ownKey("sail:v1"), ownKey("sail:voyage:v1")];
const START: Chosen = { boat: null, level: 50 };
/** For who has none: the boat most sail far in. */
const USUAL = "Clipper (I)";
/** Between two words of where the boat is. */
const EVERY_MS = 900;
const AGAIN_MS = 15_000;

function read(): Chosen {
  try {
    return { ...START, ...(JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Chosen> | null) };
  } catch {
    return START;
  }
}

function keep(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept: it lasts until the page closes.
  }
}

/** The voyage this browser was last on, so that a page opened again goes on with it. */
function underWay(): Voyage | null {
  try {
    const v = JSON.parse(localStorage.getItem(VOYAGE_KEY) ?? "null") as Partial<Voyage> | null;
    const end = (x: unknown): x is End => !!x && [(x as End).e, (x as End).n].every(Number.isFinite) && typeof (x as End).name === "string";
    return v && end(v.to) && (v.from === null || end(v.from)) ? { to: v.to, from: v.from, way: null } : null;
  } catch {
    return null;
  }
}

class Sailing {
  readonly voyage = new Watched<Voyage | null>(underWay());
  /** Where the character's boat is bound for, on a site that knows. */
  readonly bound = new Watched<End | null>(null);
  /** Steered by hand a voyage has few turns, each told; else as many as make it quicker. */
  byHand = true;
  /** The time of day, as the page writes it. */
  clock: (time: number) => string = (time) => CLOCK.format(time);
  /** Told of a place that somebody asks to sail to. */
  onSail: ((to: End) => void) | null = null;
  /** The next click on the map is where a voyage starts. */
  readonly picking = new Watched(false);
  readonly boats = new Watched<BoatKind[]>([]);
  readonly sailor = new Watched<Sailor | null>(null);
  readonly chosen = new Watched<Chosen>(read());
  /** No relay told of the boats: asked again after a while. */
  readonly unheard = new Watched(false);
  private worker: Worker | null = null;
  private id = 0;
  private at: Place | null = null;
  private lost = false;
  private region: number | null = null;
  private told = 0;
  private telling: ReturnType<typeof setTimeout> | undefined;
  /** Who asked for the wind last. */
  private wind: { id: number; told: (degrees: Float32Array) => void } | null = null;
  private asked = 0;
  /** What waits while the planner is at work, of each kind the newest alone: a boat moves on faster than a way is worked out. */
  private readonly waiting = new Map<PlannerAsk["type"], PlannerAsk>();
  private busy = false;
  /** The boats are being read, or will be anew in a while. */
  private reading = false;

  constructor() {
    me.subscribe(() => {
      this.sailor.set(null);
      this.region = null;
      const v = this.voyage.get();
      if (v && !v.from) this.start(v);
    });
    const v = this.voyage.get();
    if (v?.from) this.start(v);
  }

  /** The boat a voyage is reckoned for: the one chosen, the one sat in, or the best there is. */
  boatOf(all: BoatKind[], sailor: Sailor | null, { boat, level }: Chosen): { kind: BoatKind; level: number; boost: number } | null {
    const own = all.filter((b) => sailor?.has.includes(b.id));
    const kind = all.find((b) => b.id === boat) ?? all.find((b) => b.id === sailor?.aboard) ?? own.at(-1) ?? all.find((b) => b.name === USUAL);
    return kind ? { kind, level: sailor?.level ?? level, boost: sailor?.boost ?? 1 } : null;
  }

  sailTo(to: End) {
    this.start({ to, from: this.voyage.get()?.from ?? null, way: null });
    this.onSail?.(to);
  }

  /** The way of a voyage that goes on anyway, from the character. */
  follow(to: End) {
    this.start({ to, from: null, way: null, quiet: true });
  }

  sailFrom(from: End | null) {
    this.picking.set(false);
    const v = this.voyage.get();
    if (v) this.start({ ...v, from, way: null, old: false });
  }

  choose(over: Partial<Chosen>) {
    this.chosen.set({ ...this.chosen.get(), ...over });
    keep(KEY, this.chosen.get());
    const v = this.voyage.get();
    if (v) this.start({ ...v, old: v.way !== null });
  }

  end() {
    this.id += 1;
    this.picking.set(false);
    this.voyage.set(null);
    keep(VOYAGE_KEY, null);
  }

  /** Where the character is, as the map hears of it. `lost`: signed out, and nobody has kept where. */
  here(at: Place | null, region: number | null, lost = false) {
    const first = !this.at;
    Object.assign(this, { at, lost });
    if (region !== null && region !== this.region) {
      this.region = region;
      void this.readSailor();
    }
    const v = this.voyage.get();
    if (!v || v.from) return;
    if (!at) {
      if (lost && !v.quiet) this.picking.set(true);
      return;
    }
    if (first) {
      this.picking.set(false);
      return this.start(v);
    }
    // Where it stops is told too, however soon after the last word. It waits for a way still worked out: begun anew at every
    // step, none would ever be done.
    this.telling ??= setTimeout(() => this.tellPlace(), Math.max(0, this.told + EVERY_MS - Date.now()));
  }

  private tellPlace() {
    this.telling = undefined;
    const v = this.voyage.get();
    if (!v || v.way === "none" || v.from || !this.at) return;
    this.told = Date.now();
    this.ask({ type: "at", id: this.id, at: this.at });
  }

  /** The wind at the points of a grid, NaN where there is no sea. */
  windOver(from: Place, step: Place, across: number, up: number): Promise<Float32Array> {
    return new Promise((told) => {
      const id = ++this.asked;
      this.wind = { id, told };
      this.ask({ type: "winds", id, from, step, across, up });
    });
  }

  private start(v: Voyage) {
    const from: Place | null = v.from ? [v.from.e, v.from.n] : me.get() ? this.at : null;
    this.voyage.set(v);
    keep(VOYAGE_KEY, v.quiet ? null : { to: v.to, from: v.from });
    if (!from) {
      // Whose place is not known yet comes by itself; who has no character, or one nobody can see, says where from.
      this.picking.set(!v.quiet && (!me.get() || this.lost));
      return;
    }
    if (!this.boats.get().length) return void this.readBoats();
    const boat = this.boatOf(this.boats.get(), this.sailor.get(), this.chosen.get());
    if (!boat) return;
    const { kind, level, boost } = boat;
    this.ask({ type: "sail", id: ++this.id, to: [v.to.e, v.to.n], from, boat: { ocean: kind.ocean, open: kind.open, wind: kind.wind, level, boost }, byHand: this.byHand });
  }

  private ask(ask: PlannerAsk) {
    // A voyage begins where the boat is.
    if (ask.type === "sail") this.waiting.delete("at");
    this.waiting.set(ask.type, ask);
    this.next();
  }

  private next() {
    const [ask] = this.waiting.values();
    if (this.busy || !ask) return;
    this.busy = true;
    this.waiting.delete(ask.type);
    this.worker ??= this.begin();
    this.worker.postMessage(ask);
  }

  private begin(): Worker {
    const worker = new PlannerWorker();
    worker.onmessage = ({ data }: MessageEvent<PlannerTold>) => {
      if (data.type === "done") {
        this.busy = false;
        return this.next();
      }
      if (data.type === "winds") {
        if (data.id === this.wind?.id) this.wind.told(data.degrees);
        return;
      }
      const v = this.voyage.get();
      if (!v || data.id !== this.id) return;
      this.voyage.set({ ...v, way: data.way ?? "none", old: false });
      if (data.way?.there) keep(VOYAGE_KEY, null);
    };
    return worker;
  }

  private async readBoats() {
    if (this.reading) return;
    this.reading = true;
    try {
      this.boats.set(await readBoats());
      this.unheard.set(false);
      const v = this.voyage.get();
      if (v) this.start(v);
    } catch {
      this.unheard.set(true);
      setTimeout(() => ((this.reading = false), void this.readBoats()), AGAIN_MS);
    }
  }

  private async readSailor() {
    const [who, region] = [me.get(), this.region];
    if (!who || region === null) return;
    try {
      const sailor = await readSailor(who.id, region);
      if (me.get() !== who || this.region !== region) return;
      const boat = () => JSON.stringify(this.boatOf(this.boats.get(), this.sailor.get(), this.chosen.get()));
      const before = boat();
      this.sailor.set(sailor);
      const v = this.voyage.get();
      if (v && boat() !== before) this.start({ ...v, old: v.way !== null });
    } catch {
      setTimeout(() => void this.readSailor(), AGAIN_MS);
    }
  }
}

export const sailing = new Sailing();

if (import.meta.env.DEV) Object.assign(globalThis, { sailing });
