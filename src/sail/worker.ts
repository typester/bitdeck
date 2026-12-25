// The planner off the page's own thread.

import { unpacked, WORLD } from "#map/files.ts";
import type { WorldFile } from "#map/ground.ts";
import type { PlannerAsk, PlannerTold, Way } from "./messages.ts";
import { Planner, type Engine } from "./planner.ts";
import url from "./sail.wasm?url";

async function load(): Promise<Planner> {
  const { sea } = (await fetch(WORLD).then((r) => r.json())) as WorldFile;
  // The worker's own address is no base for one: it is built into the page's script.
  const wasm = fetch(new URL(url, self.location.origin));
  const [{ instance }, cells] = await Promise.all([WebAssembly.instantiateStreaming(wasm, {}), unpacked(sea.file)]);
  return new Planner(instance.exports as unknown as Engine, cells, sea);
}

const AGAIN_MS = 5000;

/** Nothing can be told without it: tried again until it is there. */
async function ready(): Promise<Planner> {
  for (;;) {
    try {
      return await load();
    } catch (e) {
      console.error(e);
      await new Promise((r) => setTimeout(r, AGAIN_MS));
    }
  }
}

const loaded = ready();
/** The voyage the planner is on. */
let id: number | null = null;
const tell = (told: PlannerTold) => postMessage(told);

async function answer(ask: PlannerAsk) {
  const planner = await loaded;
  const way = (w: Way | null) => tell({ type: "way", id: ask.id, way: w });
  if (ask.type === "winds") tell({ type: "winds", id: ask.id, degrees: planner.winds(ask.from, ask.step, ask.across, ask.up) });
  else if (ask.type === "sail") {
    id = ask.id;
    for (const w of planner.sail(ask.from, ask.to, ask.boat, ask.byHand)) way(w);
  } else if (ask.id === id) way(planner.at(ask.at));
}

// The page asks one thing at a time, the next once this is done.
onmessage = ({ data }: MessageEvent<PlannerAsk>) =>
  void answer(data)
    .catch((e: unknown) => console.error(e))
    .finally(() => tell({ type: "done" }));
