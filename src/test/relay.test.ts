import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTransaction, parseMessage, tablesFromInitial } from "#relay/protocol.ts";
import { fromEither, parseLossless, type Relay } from "#relay/relays.ts";
import { decode, tableShapes, type Shape } from "#relay/schema.ts";

// A small schema in the relays' format: a table with a big id, an Option, a plain enum, a nested product list and a
// timestamp wrapper.
const SCHEMA = {
  typespace: {
    types: [
      {
        Product: {
          elements: [
            { name: { some: "entity_id" }, algebraic_type: { U64: [] } },
            { name: { some: "name" }, algebraic_type: { String: [] } },
            { name: { some: "owner" }, algebraic_type: { Sum: { variants: [{ name: { some: "some" }, algebraic_type: { U64: [] } }, { name: { some: "none" }, algebraic_type: { Product: { elements: [] } } }] } } },
            { name: { some: "kind" }, algebraic_type: { Ref: 1 } },
            { name: { some: "needs" }, algebraic_type: { Array: { Ref: 2 } } },
            { name: { some: "at" }, algebraic_type: { Product: { elements: [{ name: { some: "__timestamp_micros_since_unix_epoch__" }, algebraic_type: { I64: [] } }] } } },
          ],
        },
      },
      { Sum: { variants: [{ name: { some: "Item" }, algebraic_type: { Product: { elements: [] } } }, { name: { some: "Cargo" }, algebraic_type: { Product: { elements: [] } } }] } },
      { Product: { elements: [{ name: { some: "skill_id" }, algebraic_type: { I32: [] } }, { name: { some: "level" }, algebraic_type: { I32: [] } }] } },
    ],
  },
  tables: [{ name: "thing_state", product_type_ref: 0, primary_key: [0] }],
};

const shapes = tableShapes(SCHEMA as never, ["thing_state"]);
const ID = "1008806316831896322";

describe("parseLossless", () => {
  it("keeps long integers whole outside strings and leaves strings alone", () => {
    const text = `{"a":${ID},"b":[${ID},1.6000000238418579],"c":"[${ID},1]","d":12}`;
    expect(parseLossless(text)).toEqual({ a: ID, b: [ID, 1.6000000238418579], c: `[${ID},1]`, d: 12 });
  });
});

describe("decode", () => {
  const shape = shapes.thing_state.shape as Shape;
  const expected = {
    entity_id: ID,
    name: "Spool",
    owner: "1297036693020791834",
    kind: "Cargo",
    needs: [{ skill_id: 6, level: 30 }],
    at: "1765947106000000",
  };

  it("reads relay.bitjita.com's arrays", () => {
    const row = parseLossless(`[${ID},"Spool",[0,1297036693020791834],[1,[]],[[6,30]],[1765947106000000]]`);
    expect(decode(shape, row)).toEqual(expected);
  });

  it("reads relay.bitcraftsync.app's objects", () => {
    const row = parseLossless(
      `{"entity_id":${ID},"name":"Spool","owner":[0,1297036693020791834],"kind":[1,{}],"needs":[{"skill_id":6,"level":30}],"at":{"__timestamp_micros_since_unix_epoch__":1765947106000000}}`,
    );
    expect(decode(shape, row)).toEqual(expected);
  });

  it("gives null for None", () => {
    const row = parseLossless(`[${ID},"x",[1,[]],[0,[]],[],[0]]`);
    expect((decode(shape, row) as { owner: unknown }).owner).toBeNull();
  });
});

describe("messages", () => {
  const bitjitaRow = (id: string, name: string) => JSON.stringify(`[${id},"${name}",[1,[]],[0,[]],[],[0]]`);

  it("takes rows sent as JSON strings and applies an update as a delete and an insert", () => {
    const initial = parseMessage(
      `{"InitialSubscription":{"database_update":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":1,"updates":[{"deletes":[],"inserts":[${bitjitaRow(ID, "Old")}]}]}]},"request_id":1}}`,
    );
    expect(initial.kind).toBe("initial");
    if (initial.kind !== "initial") return;
    const tables = tablesFromInitial(initial.tables, shapes);
    expect(tables.get("thing_state")?.get(ID)?.name).toBe("Old");

    const update = parseMessage(
      `{"TransactionUpdate":{"status":{"Committed":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":1,"updates":[{"deletes":[${bitjitaRow(ID, "Old")}],"inserts":[${bitjitaRow(ID, "New")}]}]}]}}}}`,
    );
    expect(update.kind).toBe("transaction");
    if (update.kind !== "transaction") return;
    const applied = applyTransaction(tables, update.tables, shapes);
    expect(applied.touched).toEqual(new Set(["thing_state"]));
    expect(applied.inserts.get("thing_state")?.map((r) => r.name)).toEqual(["New"]);
    expect(tables.get("thing_state")?.size).toBe(1);
    expect(tables.get("thing_state")?.get(ID)?.name).toBe("New");
  });

  it("names no inserted rows for a transaction that only deletes", () => {
    const tables = tablesFromInitial([{ table: "thing_state", inserts: [parseLossless(JSON.parse(bitjitaRow(ID, "Old")))], deletes: [] }], shapes);
    const update = parseMessage(
      `{"TransactionUpdate":{"status":{"Committed":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":0,"updates":[{"deletes":[${bitjitaRow(ID, "Old")}],"inserts":[]}]}]}}}}`,
    );
    if (update.kind !== "transaction") throw new Error(update.kind);
    const applied = applyTransaction(tables, update.tables, shapes);
    expect(applied.touched).toEqual(new Set(["thing_state"]));
    expect(applied.inserts.size).toBe(0);
    expect(tables.get("thing_state")?.size).toBe(0);
  });

  it("reads a refused subscription", () => {
    const m = parseMessage(`{"SubscriptionError":{"error":"module is still loading its initial state from upstream; retry shortly"}}`);
    expect(m).toEqual({ kind: "error", error: "module is still loading its initial state from upstream; retry shortly" });
  });
});

describe("one question to the relays", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const [FIRST, SECOND] = ["relay.bitcraftsync.app", "relay.bitjita.com"];

  /** Each relay answers, or fails, after so many seconds; or never does. */
  function asked(after: Record<string, [number, Error?]>) {
    const order: string[] = [];
    const answer = fromEither((relay: Relay) => {
      order.push(relay.name);
      return new Promise<string>((resolve, reject) => {
        const [seconds, error] = after[relay.name] ?? [];
        if (seconds !== undefined) setTimeout(() => (error ? reject(error) : resolve(relay.name)), seconds * 1000);
      });
    });
    const settled = answer.catch((e: Error) => e.message);
    return { order, settled };
  }

  it("goes to the second only when the first has failed or is silent", async () => {
    const quick = asked({ [FIRST]: [1] });
    const refused = asked({ [FIRST]: [1, new Error("HTTP 429")], [SECOND]: [1] });
    const silent = asked({ [SECOND]: [1] });
    await vi.advanceTimersByTimeAsync(1500);
    expect([quick.order, refused.order, silent.order]).toEqual([[FIRST], [FIRST, SECOND], [FIRST]]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(quick.order).toEqual([FIRST]);
    expect(await Promise.all([quick, refused, silent].map((a) => a.settled))).toEqual([FIRST, SECOND, SECOND]);
  });

  it("takes the first's answer still when that comes late, and fails once both have", async () => {
    const late = asked({ [FIRST]: [5], [SECOND]: [9] });
    const neither = asked({ [FIRST]: [5, new Error("closed")], [SECOND]: [3, new Error("HTTP 500")] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await late.settled).toBe(FIRST);
    expect(neither.order).toEqual([FIRST, SECOND]);
    expect(await neither.settled).toBe(`${FIRST}: closed; ${SECOND}: HTTP 500`);
  });
});
