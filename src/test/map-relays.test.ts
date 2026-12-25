import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Told } from "#map/messages.ts";
import { creature, moving, rows, SHAPES, standing } from "./map.ts";

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[][] = [];
  /** The questions added beside others, by number. */
  added = new Map<number, string[]>();
  several = false;
  closed = false;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(text: string) {
    const { Subscribe, SubscribeMulti, UnsubscribeMulti } = JSON.parse(text);
    if (UnsubscribeMulti) return void this.added.delete(UnsubscribeMulti.query_id.id);
    const { query_strings } = Subscribe ?? SubscribeMulti;
    this.sent.push(query_strings);
    if (!SubscribeMulti) return;
    this.several = true;
    this.added.set(SubscribeMulti.query_id.id, query_strings);
  }
  close() {
    this.closed = true;
  }
  /** A first answer, to the question of that number if one is given, or a change after it. */
  tell(tables: ReturnType<typeof rows>[], first = true, request_id?: number) {
    const update = { tables: tables.map((t) => ({ table_name: t.table, updates: [{ inserts: t.inserts.map((r) => JSON.stringify(r)), deletes: t.deletes.map((r) => JSON.stringify(r)) }] })) };
    this.onmessage?.({ data: JSON.stringify(first ? { InitialSubscription: { database_update: update, request_id } } : { TransactionUpdateLight: { update } }) });
  }
  /** The answer to the question with these words among those added. */
  answer(words: string, tables: ReturnType<typeof rows>[]) {
    const id = [...this.added].find(([, queries]) => queries.some((q) => q.includes(words)))![0];
    const update = { tables: tables.map((t) => ({ table_name: t.table, updates: [{ inserts: t.inserts.map((r) => JSON.stringify(r)) }] })) };
    this.onmessage?.({ data: JSON.stringify({ SubscribeMultiApplied: { request_id: id, query_id: { id }, update } }) });
  }
}

const kept = new Map<string, unknown>();
vi.mock("#map/stored.ts", () => ({ stored: async (key: string) => kept.get(key) ?? null, store: async (key: string, value: unknown) => kept.set(key, value) }));
vi.mock("#relay/schema.ts", async (real) => ({ ...(await real<object>()), shapesFor: vi.fn(async () => SHAPES) }));
/** The file with the places, made with the ground. */
let file: unknown = null;
vi.mock("#map/files.ts", () => ({ unpacked: async () => new TextEncoder().encode(JSON.stringify(file)).buffer }));

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const relay = (s: FakeSocket) => new URL(s.url).host;
const [CRAFTSYNC, BITJITA] = ["relay.bitcraftsync.app:3014", "relay.bitjita.com"];

beforeEach(() => {
  vi.useFakeTimers({ now: 1e12 });
  vi.resetModules();
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.all = [];
  kept.clear();
  file = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a connection", () => {
  async function socket(sort?: "busy" | "quiet" | "once") {
    const { Socket } = await import("#map/socket.ts");
    const heard = { first: vi.fn(), change: vi.fn(), info: vi.fn() };
    return { s: new Socket("idc-14", ["a"], heard, sort), heard, Socket };
  }
  const status = (heard: { info: ReturnType<typeof vi.fn> }) => heard.info.mock.lastCall![0].status;

  it("asks once it is open, and hands on the answer and what follows", async () => {
    const { s, heard } = await socket();
    await seconds(0);
    const [ws] = FakeSocket.all;
    expect(ws.url).toMatch(/light=true$/);
    ws.open();
    expect(ws.sent).toEqual([["a"]]);
    ws.tell([rows("t", [])], false);
    expect(heard.change).not.toHaveBeenCalled();
    ws.tell([rows("t", [["1"]])]);
    ws.tell([rows("t", [["2"]])], false);
    expect([heard.first.mock.calls.length, heard.change.mock.calls.length, status(heard)]).toEqual([1, 1, "live"]);
    s.ask(["b"]);
    s.ask(["b"]);
    expect(ws.sent).toEqual([["a"], ["b"]]);
  });

  it("takes no answer to what was asked before for one to the last question", async () => {
    const { s, heard } = await socket();
    await seconds(0);
    const [ws] = FakeSocket.all;
    ws.open();
    s.ask(["b"]);
    ws.tell([rows("t", [["old"]])], true, 1);
    expect(heard.first).not.toHaveBeenCalled();
    ws.tell([rows("t", [["new"]])], true, 2);
    expect(heard.first.mock.calls).toEqual([[[rows("t", [["new"]])]]]);
  });

  it("asks several questions each by itself, lets go of one alone, and asks all that are left after a drop", async () => {
    const { Several } = await import("#map/socket.ts");
    const heard = { first: vi.fn(), change: vi.fn(), idle: vi.fn() };
    const s = new Several("idc-14", heard);
    s.keep(new Map([["trees", ["a"]], ["ore", ["b", "c"]]]));
    await seconds(0);
    const [ws] = FakeSocket.all;
    ws.open();
    expect([...ws.added.values()]).toEqual([["a"], ["b", "c"]]);
    ws.answer("b", [rows("t", [["1"]])]);
    expect(heard.first.mock.calls).toEqual([["ore", [rows("t", [["1"]])]]]);
    s.keep(new Map([["ore", ["b", "c"]], ["clay", ["d"]]]));
    expect([...ws.added.values()]).toEqual([["b", "c"], ["d"]]);
    expect(ws.sent).toHaveLength(3);
    ws.onclose!();
    await seconds(1);
    FakeSocket.all[1].open();
    expect([...FakeSocket.all[1].added.values()]).toEqual([["b", "c"], ["d"]]);
  });

  it("waits for no answer to a question let go of", async () => {
    const { Several } = await import("#map/socket.ts");
    const heard = { first: vi.fn(), idle: vi.fn() };
    const s = new Several("idc-14", heard);
    s.keep(new Map([["trees", ["a"]]]));
    await seconds(0);
    const [ws] = FakeSocket.all;
    ws.open();
    s.keep(new Map());
    await seconds(15);
    // Asked again, one never answered means a dead connection.
    s.keep(new Map([["ore", ["b"]]]));
    await seconds(29);
    expect(FakeSocket.all).toHaveLength(1);
    await seconds(3);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("answers a question asked once and lets go of it, asked again after a drop, and is closed a while after the last", async () => {
    const { Several } = await import("#map/socket.ts");
    const heard = { first: vi.fn(), idle: vi.fn() };
    const s = new Several("idc-14", heard);
    const answer = s.once(["a"]);
    s.keep(new Map([["ore", ["b"]]]));
    await seconds(0);
    FakeSocket.all[0].open();
    FakeSocket.all[0].onclose!();
    await seconds(3);
    const ws = FakeSocket.all[1];
    ws.open();
    expect([...ws.added.values()]).toEqual([["a"], ["b"]]);
    ws.answer("a", [rows("t", [["1"]])]);
    expect(await answer).toEqual([rows("t", [["1"]])]);
    expect([[...ws.added.values()], heard.first.mock.calls]).toEqual([[["b"]], []]);
    s.keep(new Map());
    await seconds(19);
    expect(ws.closed).toBe(false);
    await seconds(2);
    expect([ws.closed, heard.idle.mock.calls.length]).toEqual([true, 1]);
  });

  it("goes to the other relay when one does not open or answer, and tells after two that neither does", async () => {
    const { heard } = await socket();
    await seconds(0);
    expect(relay(FakeSocket.all[0])).toBe(CRAFTSYNC);
    await seconds(8 + 1);
    expect(relay(FakeSocket.all[1])).toBe(BITJITA);
    expect(status(heard)).toBe("connecting");
    FakeSocket.all[1].open();
    await seconds(30 + 2);
    expect(FakeSocket.all.map(relay)).toEqual([CRAFTSYNC, BITJITA, CRAFTSYNC]);
    expect(status(heard)).toBe("offline");
  });

  it("begins with the relay that answered in place of the first, for ten minutes", async () => {
    const { Socket, heard } = await socket();
    await seconds(9);
    FakeSocket.all[1].open();
    FakeSocket.all[1].tell([]);
    new Socket("idc-14", ["b"], heard);
    await seconds(1);
    expect(relay(FakeSocket.all[2])).toBe(BITJITA);
    await seconds(600);
    FakeSocket.all = [];
    new Socket("idc-14", ["c"], heard);
    await seconds(1);
    expect(FakeSocket.all.map(relay)).toContain(CRAFTSYNC);
  });

  it("comes back to the same relay after a drop, and after a silence where there is never one", async () => {
    const { heard } = await socket("busy");
    await seconds(0);
    FakeSocket.all[0].open();
    FakeSocket.all[0].tell([]);
    FakeSocket.all[0].onclose!();
    expect(status(heard)).toBe("reconnecting");
    await seconds(1);
    FakeSocket.all[1].open();
    FakeSocket.all[1].tell([]);
    await seconds(44);
    FakeSocket.all[1].tell([], false);
    await seconds(44);
    expect(FakeSocket.all).toHaveLength(2);
    await seconds(3);
    expect(FakeSocket.all.map(relay)).toEqual([CRAFTSYNC, CRAFTSYNC, CRAFTSYNC]);
  });

  it("is over after its one answer, or once closed", async () => {
    const { heard } = await socket("once");
    await seconds(0);
    FakeSocket.all[0].open();
    FakeSocket.all[0].tell([]);
    expect([FakeSocket.all[0].closed, heard.first.mock.calls.length]).toEqual([true, 1]);
    const { s } = await socket();
    s.close();
    await seconds(120);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("the map's feeds", () => {
  const told: Told[] = [];
  const of = <T extends Told["type"]>(type: T) => told.filter((t): t is Extract<Told, { type: T }> => t.type === type);
  const [FERNS, METEOR] = [125, 221899210];
  /** The open socket that asks for this: by the last of its questions, or among those beside one another. */
  const asking = (words: string) => FakeSocket.all.findLast((s) => !s.closed && [...(s.several ? s.added.values() : s.sent.slice(-1))].flat().some((q) => q.includes(words)));
  const resource = (id: number, kind: number) => [`${id}`, kind, 0];

  async function feeds() {
    told.length = 0;
    const { Feeds } = await import("#map/feeds.ts");
    const f = new Feeds(() => Date.now() / 1000, (t) => void told.push(t));
    // Each opens as soon as it is made.
    const go = async (s = 1) => {
      for (let i = 0; i < s * 10; i++) {
        await vi.advanceTimersByTimeAsync(100);
        FakeSocket.all.filter((w) => !w.readyState && !w.closed).forEach((w) => w.open());
      }
    };
    return { f, go };
  }

  it("keep each region on screen live, and let go of one that is not", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "kinds", creatures: [1], resources: [] });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(3);
    asking("enemy_mob_monitor_state")!.tell([rows("enemy_mob_monitor_state", [creature("a", 1, 5, 6)]), rows("mobile_entity_state", [moving("a", 7, 8)])]);
    f.tick();
    const [marks] = of("marks").filter((m) => m.layer === "creatures");
    expect([marks.region, marks.runs, [...marks.data.slice(2, 4)]]).toEqual([14, [[1, 0, 1]], [7, 8]]);
    expect(of("counts")[0]).toMatchObject({ layer: "creatures", counts: [[1, 1]] });
    told.length = 0;
    f.tick();
    expect(told).toEqual([]);
    f.ask({ type: "regions", regions: [], close: true });
    await go(1);
    expect(of("gone")).toEqual([{ type: "gone", region: 14 }]);
    expect(asking("enemy_mob_monitor_state")).toBeUndefined();
  });

  it("count a kind in one square before asking for it all, and remember the count", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "kinds", creatures: [], resources: [{ id: METEOR, group: null }] });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(4);
    const probe = asking("location_state.x >=")!;
    probe.answer(`resource_id = ${METEOR}`, [rows("resource_state", [])]);
    await go(1);
    const all = asking(`WHERE resource_id = ${METEOR}`)!;
    all.answer(`${METEOR}`, [rows("resource_state", [resource(1, METEOR), resource(2, METEOR)]), rows("location_state", [standing("1", 1, 1), standing("2", 2, 2)])]);
    f.tick();
    expect(of("counts").at(-1)).toMatchObject({ layer: "resources", counts: [[METEOR, 2]] });
    expect(kept.get("counts:14")).toEqual([[METEOR, [2, expect.any(Number)]]]);
    expect(of("over").at(-1)!.kinds).toEqual([]);
  });

  it("say what is still to come, from the first word on, and that a question was taken in", async () => {
    const { f, go } = await feeds();
    const now = () => (f.tick(), of("waiting").at(-1));
    f.ask({ type: "others", shown: true });
    f.ask({ type: "kinds", creatures: [1], resources: [{ id: METEOR, group: null }] });
    f.ask({ type: "regions", regions: [14], close: true });
    expect(now()).toEqual({ type: "waiting", heard: 3, creatures: true, players: true, resources: [METEOR] });
    await go(4);
    expect(now()).toMatchObject({ creatures: true, players: true, resources: [METEOR] });
    asking("enemy_mob_monitor_state")!.tell([]);
    expect(now()).toMatchObject({ creatures: false, players: false, resources: [METEOR] });
    asking("location_state.x >=")!.answer(`resource_id = ${METEOR}`, [rows("resource_state", [])]);
    await go(1);
    expect(now()).toMatchObject({ resources: [METEOR] });
    asking(`WHERE resource_id = ${METEOR}`)!.answer(`${METEOR}`, []);
    expect(now()).toMatchObject({ creatures: false, players: false, resources: [] });
    told.length = 0;
    f.tick();
    expect(of("waiting")).toEqual([]);
    // Nothing is changed by it, but the page has to know that it was heard.
    f.ask({ type: "middle", e: 1, n: 1, region: 14 });
    expect(now()).toMatchObject({ heard: 4, resources: [] });
  });

  it("ask for a group at once, for another beside it, and tell of none where there is none", async () => {
    const { f, go } = await feeds();
    const [trees, ore] = [[31, 32], [41]];
    const picked = (...groups: [string, number[]][]) => f.ask({ type: "kinds", creatures: [], resources: groups.flatMap(([group, ids]) => ids.map((id) => ({ id, group }))) });
    picked(["g:3:Tree", trees]);
    f.ask({ type: "regions", regions: [14], close: true });
    await go(4);
    const all = asking("location_state.x >=")!;
    all.answer("location_state.x >=", [rows("resource_state", [resource(1, 31)])]);
    all.answer("FROM claim_state", []);
    await go(1);
    expect(all.added.size).toBe(1);
    all.answer("= 31", [rows("resource_state", [resource(1, 31)]), rows("location_state", [standing("1", 1, 1)])]);
    f.tick();
    expect(of("counts").at(-1)!.counts).toEqual([[31, 1], [32, 0]]);
    picked(["g:3:Tree", trees], ["g:4:Ore", ore]);
    await go(1);
    all.answer("location_state.x >=", []);
    await go(1);
    expect([...all.added.values()].map((q) => q.length)).toEqual([4, 2]);
    picked(["g:4:Ore", ore]);
    f.tick();
    expect([all.added.size, of("counts").at(-1)!.counts]).toEqual([1, []]);
  });

  it("ask for the few before the many", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "world", regions: [14], places: "" });
    f.ask({ type: "kinds", creatures: [], resources: [31, 32, 33].map((id) => ({ id, group: null })) });
    f.ask({ type: "regions", regions: [14], close: false });
    await go(4);
    const line = asking("location_state.x >=")!;
    line.answer("location_state.x >=", [rows("resource_state", [resource(1, 31), resource(2, 31), resource(3, 33)])]);
    await go(1);
    expect(line.sent.slice(-3).map((q) => q[0])).toEqual([32, 33, 31].map((id) => `SELECT * FROM resource_state WHERE resource_id = ${id}`));
  });

  it("show a kind there is too much of round the view's middle, wherever that goes", async () => {
    kept.set("counts:14", [[FERNS, [Infinity, Date.now()]]]);
    const { f, go } = await feeds();
    f.ask({ type: "middle", e: 9200, n: 6900, region: 14 });
    f.ask({ type: "kinds", creatures: [], resources: [{ id: FERNS, group: null }] });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(4);
    expect(of("over").at(-1)).toEqual({ type: "over", region: 14, kinds: [FERNS] });
    expect(of("near").at(-1)).toEqual({ type: "near", square: { e: 9200, n: 6900, half: 200 }, kinds: [FERNS] });
    const near = asking(`resource_id = ${FERNS}`)!;
    expect(near.sent[0][0]).toContain("location_state.x >= 27000 AND location_state.x <= 28200");
    near.tell([rows("resource_state", [resource(1, FERNS)]), rows("location_state", [standing("1", 9201, 6901)])]);
    f.tick();
    expect(of("marks").filter((m) => m.region === 0 && m.layer === "resources").at(-1)!.runs).toEqual([[FERNS, 0, 1]]);
    f.ask({ type: "middle", e: 9400, n: 6900, region: 14 });
    await go(2);
    f.ask({ type: "middle", e: 9401, n: 6900, region: 14 });
    expect(of("near").at(-1)!.square!.e).toBe(9401);
    expect(near.sent.at(-1)![0]).toContain("location_state.x >= 27603");
    f.ask({ type: "kinds", creatures: [], resources: [] });
    expect(of("near").at(-1)).toEqual({ type: "near", square: null, kinds: [] });
    expect(near.closed).toBe(true);
  });

  it("find one that turns out too much after all, and leave it out", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "kinds", creatures: [], resources: [{ id: METEOR, group: null }] });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(4);
    asking("location_state.x >=")!.answer("location_state.x >=", [rows("resource_state", [])]);
    await go(1);
    asking(`WHERE resource_id = ${METEOR}`)!.answer(`${METEOR}`, [rows("resource_state", Array.from({ length: 50_001 }, (_, i) => resource(i, METEOR)))]);
    await go(1);
    expect(of("over").at(-1)!.kinds).toEqual([METEOR]);
    f.tick();
    expect(of("counts").at(-1)).toMatchObject({ layer: "resources", counts: [] });
  });

  it("close everything while the map is out of sight, and take it up again", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "kinds", creatures: [1], resources: [] });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(3);
    expect(asking("enemy_mob_monitor_state")).toBeDefined();
    f.ask({ type: "sleep", asleep: true });
    await go(1);
    expect(asking("enemy_mob_monitor_state")).toBeUndefined();
    f.ask({ type: "sleep", asleep: false });
    await go(2);
    expect(asking("enemy_mob_monitor_state")).toBeDefined();
  });

  it("ask for nothing that moves until some of it is wanted, and for the players from close by alone", async () => {
    const { f, go } = await feeds();
    const moves = () => ["enemy_mob_monitor_state", "FROM signed_in_player_state"].map((words) => asking(words) !== undefined);
    f.ask({ type: "regions", regions: [14], close: false });
    await go(3);
    expect(moves()).toEqual([false, false]);
    f.ask({ type: "others", shown: true });
    f.ask({ type: "kinds", creatures: [1], resources: [] });
    await go(1);
    expect(moves()).toEqual([true, false]);
    f.ask({ type: "regions", regions: [14], close: true });
    await go(1);
    expect(moves()).toEqual([true, true]);
    f.ask({ type: "kinds", creatures: [], resources: [] });
    f.ask({ type: "others", shown: false });
    await go(1);
    expect(moves()).toEqual([false, false]);
  });

  it("have the places from the file at first, and from the relays from close by and for the claims' list", async () => {
    const place = (name: string) => ({ region: 14, places: [{ id: "1", kind: "claim", name, e: 1, n: 1, services: [] }], stones: [], banks: [] });
    file = { made: Date.now() - 2 * 24 * 3600_000, regions: { 14: place("As it was") } };
    const { f, go } = await feeds();
    f.ask({ type: "world", regions: [14], places: "places.bin" });
    f.ask({ type: "regions", regions: [14], close: false });
    await go(3);
    expect([of("places").at(-1)!.places[0].name, FakeSocket.all]).toEqual(["As it was", []]);
    f.ask({ type: "places" });
    await go(2);
    const claim = rows("claim_state", [["1", "0", "0", "As it is", false]]);
    const at = rows("claim_local_state", [["1", 0, [0, [3, 3, 1]]]]);
    asking("FROM claim_state")!.answer("FROM claim_state", [claim, at]);
    await go(1);
    expect(of("places").at(-1)!.places.map((p) => p.name)).toEqual(["As it is"]);
    // Read just now, they are not asked for again from close by; but the file's would be.
    f.ask({ type: "regions", regions: [14], close: true });
    await go(2);
    expect(asking("FROM claim_state")).toBeUndefined();
    kept.clear();
    f.ask({ type: "regions", regions: [], close: true });
    await go(1);
    f.ask({ type: "regions", regions: [14], close: true });
    await go(2);
    expect(asking("FROM claim_state")).toBeDefined();
  });

  it("have the places as new as whoever wants them newest, asked for at the same moment", async () => {
    file = { made: Date.now() - 3600_000, regions: { 14: { region: 14, places: [], stones: [], banks: [] } } };
    const { f, go } = await feeds();
    f.ask({ type: "world", regions: [14], places: "places.bin" });
    f.ask({ type: "regions", regions: [14], close: true });
    await go(2);
    expect(asking("FROM claim_state")).toBeDefined();
  });

  it("ask all that stands in a region on one connection", async () => {
    const { f, go } = await feeds();
    f.ask({ type: "world", regions: [14], places: "" });
    f.ask({ type: "kinds", creatures: [], resources: [{ id: METEOR, group: null }] });
    f.ask({ type: "regions", regions: [14], close: true });
    f.ask({ type: "orders", region: 14 });
    await go(4);
    expect(FakeSocket.all).toHaveLength(1);
    expect(["location_state.x >=", "FROM claim_state", "FROM sell_order_state"].every((words) => asking(words) === FakeSocket.all[0])).toBe(true);
  });

  describe("know of a character watched", () => {
    const PERSON = { id: "77", identity: "0xab" };
    const person = () => of("person").at(-1)!.person;

    /** Signed in, in region 14; `where` tells of a place of theirs. */
    async function watched() {
      const { f, go } = await feeds();
      f.ask({ type: "people", people: [PERSON] });
      await go(2);
      asking("user_region_state")!.tell([rows("user_region_state", [[["ab"], 14]]), rows("signed_in_player_state", [["77"]])]);
      await go(1);
      const near = asking("mobile_entity_state WHERE entity_id = 77")!;
      const where = (e: number, n: number, dimension: number, first = false) => near.tell([rows("mobile_entity_state", [moving("77", e, n, dimension)])], first);
      return { f, go, near, where };
    }

    it("where they are, and in a building where its way out leads, asked for once", async () => {
      const { go, where } = await watched();
      expect(person()).toMatchObject({ id: "77", region: 14, online: true, inside: false, path: null, sought: true });
      where(1, 2, 55, true);
      expect(person()).toMatchObject({ inside: true, path: null, sought: true });
      where(2, 2, 55);
      await go(1);
      const doors = FakeSocket.all.filter((s) => s.sent.flat().some((q) => q.includes("location_state.dimension = 55")));
      expect(doors).toHaveLength(1);
      doors[0].tell([rows("portal_state", [["1", "0", 30, 60, 1]])]);
      expect(person()).toMatchObject({ inside: true, path: [10, 20, 10, 20, expect.any(Number), 0], sought: false });
      where(12, 20, 1);
      expect(person()).toMatchObject({ inside: false });
      expect(person().path!.slice(2, 4)).toEqual([12, 20]);
      where(1, 2, 55);
      expect(person().path!.slice(2, 4)).toEqual([10, 20]);
      expect(FakeSocket.all.filter((s) => s.sent.flat().some((q) => q.includes("location_state.dimension = 55")))).toHaveLength(1);
    });

    it("nothing of a building they have left again before its way out was told", async () => {
      const { go, where } = await watched();
      where(1, 2, 55, true);
      await go(1);
      const doors = asking("location_state.dimension = 55")!;
      where(500, 600, 1);
      doors.tell([rows("portal_state", [["1", "0", 30, 60, 1]])]);
      expect(person()).toMatchObject({ inside: false });
      expect(person().path!.slice(2, 4)).toEqual([500, 600]);
    });

    it("that there is no more to come where their region knows of no place, nor a way out", async () => {
      const { near } = await watched();
      near.tell([]);
      expect(person()).toMatchObject({ path: null, sought: false });
      const { go, where } = await watched();
      where(1, 2, 56, true);
      await go(1);
      asking("location_state.dimension = 56")!.tell([]);
      expect(person()).toMatchObject({ inside: true, path: null, sought: false });
    });

    it("that nobody knows of them", async () => {
      const { f, go } = await feeds();
      f.ask({ type: "people", people: [PERSON] });
      await go(2);
      asking("user_region_state")!.tell([]);
      expect(person()).toMatchObject({ region: null, online: false, sought: false });
    });

    it("nothing of a guest signed out but that, and where they are once they come", async () => {
      const { f, go } = await feeds();
      f.ask({ type: "people", people: [PERSON, { id: "88", identity: "0xcd", guest: true }] });
      await go(2);
      const all = asking("user_region_state")!;
      all.tell([rows("user_region_state", [[["ab"], 14], [["cd"], 9]]), rows("signed_in_player_state", [["77"]])]);
      await go(1);
      expect([!!asking("entity_id = 77"), FakeSocket.all.some((s) => s.sent.flat().some((q) => q.includes("mobile_entity_state WHERE entity_id = 88")))]).toEqual([true, false]);
      all.tell([rows("signed_in_player_state", [["88"]])], false);
      await go(1);
      expect(asking("mobile_entity_state WHERE entity_id = 88")).toBeDefined();
    });

    it("that they signed out", async () => {
      const { near } = await watched();
      asking("user_region_state")!.tell([rows("signed_in_player_state", [], [["77"]])], false);
      expect(person().online).toBe(false);
      expect(near.closed).toBe(false);
    });
  });
});
