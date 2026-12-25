import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import type { PlannerAsk, PlannerTold } from "#sail/messages.ts";

afterEach(() => (vi.unstubAllGlobals(), vi.useRealTimers(), vi.restoreAllMocks()));

/** Open ocean, 100 cells each way. */
const sea = { file: "sea.bin", cols: 100, rows: 100, col0: 100, row0: 100 };
const files: Record<string, () => Response> = {
  "world.json": () => Response.json({ sea }),
  "sea.bin": () => new Response(gzipSync(new Uint8Array(2500).fill(0b10101010))),
  "sail.wasm": () => new Response(readFileSync(new URL("../sail/sail.wasm", import.meta.url)), { headers: { "content-type": "application/wasm" } }),
};

it("tries for its files until they are there, and says when it is done, with an answer or without", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const told: PlannerTold[] = [];
  let offline = true;
  vi.stubGlobal("self", { location: { origin: "http://here" } });
  vi.stubGlobal("postMessage", (t: PlannerTold) => told.push(t));
  vi.stubGlobal("onmessage", null);
  vi.stubGlobal("fetch", async (url: string | URL) => {
    if (offline) throw new TypeError("offline");
    return files[String(url).split("/").at(-1)!]();
  });
  await import("#sail/worker.ts");
  const ask = (data: PlannerAsk) => (globalThis.onmessage as unknown as (e: object) => void)({ data });
  const until = (n: number) => vi.waitFor(() => expect(told.filter((t) => t.type === "done")).toHaveLength(n), { timeout: 5000 });

  ask({ type: "at", id: 0, at: [500, 500] });
  await vi.advanceTimersByTimeAsync(4000);
  expect(told).toEqual([]);
  offline = false;
  await vi.advanceTimersByTimeAsync(2000);
  await until(1);
  // It is on no voyage yet.
  expect(told).toEqual([{ type: "done" }]);
  ask({ type: "sail", id: 1, from: [450, 500], to: [700, 600], boat: { ocean: 23, open: 26, wind: 1, level: 50, boost: 1 } });
  await until(2);
  expect(told.slice(1)).toMatchObject([{ type: "way", id: 1, way: { saves: null } }, { type: "way", id: 1 }, { type: "done" }]);
  ask({ type: "at", id: 1, at: [460, 505] });
  await until(3);
  expect(told.slice(4)).toMatchObject([{ type: "way", id: 1 }, { type: "done" }]);
});
