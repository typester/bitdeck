import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "#relay/schema.ts";

/** Made up: by lower-case name, the id and the account. */
const PEOPLE: Record<string, [id: string, identity: string, name: string]> = { fernia: ["11", "0xaa", "Fernia"], fernlos: ["12", "bb", "FernLos"], quillon: ["13", "0xcc", "Quillon"] };
/** Each question, by its queries, and the answers held back. */
let asked: string[][] = [];
let hold: Promise<void> | null = null;
const query = vi.fn(async (_module: string, _tables: string[], queries: string[]) => {
  asked.push(queries);
  await hold;
  const wanted = Object.entries(PEOPLE).filter(([key]) => queries.some((q) => q.includes(`= '${key}'`) || (q.includes(">= '") && key.startsWith(/>= '([^']+)'/.exec(q)![1]))));
  return new Map<string, Row[]>([
    ["player_username_state", wanted.map(([, [entity_id, , username]]) => ({ entity_id, username }))],
    ["user_state", wanted.map(([, [entity_id, identity]]) => ({ entity_id, identity }))],
  ]);
});
vi.mock("#relay/oneshot.ts", () => ({ query }));

beforeEach(() => {
  vi.resetModules();
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  [asked, hold] = [[], null];
});
afterEach(() => void vi.unstubAllGlobals());

const load = async () => ({ ...(await import("#data/players.ts")), ...(await import("#data/names.ts")) });

describe("a character looked up by name", () => {
  it("takes one question for its name and its account, several at once the same one, and none a second time", async () => {
    const { lookUp } = await load();
    const [a, b, none] = await Promise.all([lookUp("FERNIA"), lookUp(" fernlos "), lookUp("nobody")]);
    expect(a).toEqual({ entityId: "11", identity: "0xaa", name: "Fernia" });
    expect(b).toEqual({ entityId: "12", identity: "0xbb", name: "FernLos" });
    expect(none).toBeNull();
    expect(asked).toHaveLength(1);
    expect(await lookUp("fernia")).toEqual(a);
    expect(asked).toHaveLength(1);
  });

  it("asks nothing for one offered under a field, and keeps it", async () => {
    const { lookUp, starts } = await load();
    await starts.load("fe");
    expect(await lookUp("Fernlos")).toMatchObject({ entityId: "12" });
    expect(asked).toHaveLength(1);
    expect(localStorage.getItem("players:v1")).toContain("FernLos");
    expect(localStorage.getItem("players:v1")).not.toContain("Fernia");
  });

  it("waits for the names on their way rather than ask beside them", async () => {
    const { lookUp, starts } = await load();
    let go = () => {};
    hold = new Promise((r) => (go = r));
    void starts.load("qu");
    const found = lookUp("quillon");
    go();
    expect(await found).toMatchObject({ name: "Quillon" });
    expect(asked).toHaveLength(1);
  });
});
