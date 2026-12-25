// A voyage worked out with the engine (crates/sail) and kept up as the boat goes: apart from the worker it runs in, which
// only loads the engine and passes on what is asked and told.

import { along, passed, REACHED } from "./course.ts";
import type { BoatInWind, Place, Turn, Way } from "./messages.ts";

/** What crates/sail gives out. Places are in tiles, east and north. */
export interface Engine {
  memory: WebAssembly.Memory;
  room(length: number): number;
  chart(cols: number, rows: number, col0: number, row0: number): void;
  blow(time: number): void;
  boat(ocean: number, open: number, wind: number, level: number, boost: number): void;
  head_for(e: number, n: number, byWind: number): number;
  way(e: number, n: number, turn: number, byWind: number): number;
  out(): number;
  straight(e: number, n: number, toE: number, toN: number): number;
  wind(e: number, n: number): number;
  water(e: number, n: number): number;
}

export interface Chart {
  cols: number;
  rows: number;
  col0: number;
  row0: number;
}

/** Seconds that one more turn has to save, for whoever steers by hand. */
const TURN_S = 20;
/** Off the way by so many tiles, a boat is shown another from where it is, once that saves so many seconds. */
const [ASIDE, BETTER_S] = [15, 10];
/** The wind turns by two degrees or so in this time. */
const WIND_MS = 3600_000;

const sum = (turns: Turn[], of: "seconds" | "tiles") => turns.reduce((all, t) => all + t[of], 0);

export class Planner {
  private way: Way | null = null;
  private to: Place = [0, 0];
  private turn = TURN_S;
  /** When the wind was last worked out, and when the way was. */
  private blown = 0;
  private headed = 0;

  constructor(private readonly engine: Engine, sea: ArrayBuffer, { cols, rows, col0, row0 }: Chart) {
    const at = engine.room(sea.byteLength);
    new Uint8Array(engine.memory.buffer, at, sea.byteLength).set(new Uint8Array(sea));
    engine.chart(cols, rows, col0, row0);
  }

  /** Has the wind blow as it does now. */
  private blow() {
    if (Date.now() - this.blown < WIND_MS / 6) return;
    this.blown = Date.now();
    this.engine.blow(this.blown);
  }

  /** The quickest way, told once at once and once more with what it saves; null where there is none. */
  *sail(from: Place, to: Place, { ocean, open, wind, level, boost }: BoatInWind, byHand = true): Generator<Way | null> {
    this.blow();
    this.engine.boat(ocean, open, wind, level, boost);
    Object.assign(this, { to, headed: this.blown, turn: byHand ? TURN_S : 0 });
    const landing = this.engine.head_for(...to, 1);
    this.way = landing < 0 ? null : this.plan(from, landing, null);
    yield this.way;
    if (!this.way) return;
    this.engine.head_for(...to, 0);
    this.way = { ...this.way, saves: sum(this.turns(from, 0), "seconds") - this.way.seconds };
    yield this.way;
  }

  /** The way as it is with the boat here now. */
  at(place: Place): Way | null {
    let { way } = this;
    if (!way || way.there) return way;
    if (Date.now() - this.headed > WIND_MS) {
      // By now another way may be the quicker.
      this.blow();
      this.headed = this.blown;
      this.engine.head_for(...this.to, 1);
      way = this.way = this.plan(place, way.walk[1], way.saves) ?? way;
    }
    const last = way.turns.at(-1)!;
    if (along(place, [last.e, last.n]) < REACHED) return (this.way = { ...way, there: true, next: way.turns.length - 1, seconds: 0, tiles: 0 });
    const on = passed(way.turns, way.next, place);
    const straight = (next: number) => this.engine.straight(...place, way.turns[next].e, way.turns[next].n);
    let next = on?.next ?? 0;
    let seconds = on && this.engine.water(...place) ? straight(next) : Infinity;
    // Near a turn, the one after may still lie behind the land that this one goes round.
    while (seconds === Infinity && next > way.next) seconds = straight(--next);
    const after = way.turns.slice(next + 1);
    seconds += sum(after, "seconds");
    if (seconds === Infinity || on!.off > ASIDE) {
      // Ashore, land ahead, or gone aside for something: the way from here.
      const again = this.plan(place, way.walk[1], way.saves);
      if (again && again.seconds < seconds - BETTER_S) return (this.way = again);
    }
    if (seconds < Infinity) {
      const tiles = along(place, [way.turns[next].e, way.turns[next].n]) + sum(after, "tiles");
      this.way = { ...way, next, seconds, tiles, walk: [0, way.walk[1]] };
    }
    return this.way;
  }

  /** The wind at the points of a grid from the south-west, degrees from east toward north; NaN where there is no sea. */
  winds(from: Place, step: Place, across: number, up: number): Float32Array<ArrayBuffer> {
    this.blow();
    const degrees = new Float32Array(across * up);
    for (let i = 0; i < degrees.length; i++) {
      const [e, n] = [from[0] + (i % across) * step[0], from[1] + Math.floor(i / across) * step[1]];
      degrees[i] = this.engine.water(e, n) ? this.engine.wind(e, n) : NaN;
    }
    return degrees;
  }

  private plan(from: Place, landing: number, saves: number | null): Way | null {
    const turns = this.turns(from, 1);
    if (!turns.length) return null;
    const walk = along(from, [turns[0].e, turns[0].n]);
    return { turns, next: Math.min(1, turns.length - 1), seconds: sum(turns, "seconds"), tiles: sum(turns, "tiles"), saves, walk: [walk < 5 ? 0 : walk, landing], there: false };
  }

  private turns(from: Place, byWind: number): Turn[] {
    const count = this.engine.way(...from, this.turn, byWind);
    const all = new Float64Array(this.engine.memory.buffer, this.engine.out(), count * 4);
    return Array.from({ length: count }, (_, i) => ({ e: all[i * 4], n: all[i * 4 + 1], seconds: all[i * 4 + 2], tiles: all[i * 4 + 3] }));
  }
}
