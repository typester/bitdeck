// Makes the map's ground: every open region's terrain, the roads and squares paved on it, its places and the sea, read
// from the community relays' public tables into public/map/. Some 1.5 GB to read, and eight minutes: run it when the
// towns have changed, not for every build, which takes the files as last published (scripts/files.ts).
//
//   npm run world -- [region …]     the ground of those regions alone, the others' and the sea kept as they are
//   npm run world -- places         the places alone, in some seconds

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import type { WorldFile } from "#map/ground.ts";
import { PLACE_QUERIES, PLACE_TABLES, readPlaces } from "#map/places.ts";
import type { Places } from "#map/messages.ts";
import { shapesFor } from "#relay/schema.ts";
import { CHUNKS, PAVED, paving, Sea, SIZE, terrain, type Row } from "./ground.ts";

const OUT = new URL("../public/map/", import.meta.url).pathname;

const RELAYS = [
  { name: "bitcraftsync", url: (n: number) => `wss://relay.bitcraftsync.app:${3000 + n}/v1/database/${moduleOf(n)}/subscribe?compression=None` },
  { name: "bitjita", url: (n: number) => `wss://relay.bitjita.com/v1/database/${moduleOf(n)}/subscribe?compression=None` },
];
const moduleOf = (n: number) => (n ? `idc-${n}` : "idc-global");

type Tables = Map<string, Row[]>;

/** A row as its columns in order; ids of 16 digits or more as strings. */
function columns(text: string): Row {
  const row = JSON.parse(text.replace(/(?<=[[:,]\s*)\d{16,}(?=\s*[,\]}])/g, '"$&"')) as Row | Record<string, unknown>;
  return Array.isArray(row) ? row : Object.values(row);
}

/** Asks one list of queries after another on a socket: a new Subscribe takes the place of the last. */
class Asker {
  private ws: WebSocket | null = null;
  private waiting: { resolve: (t: Tables) => void; reject: (e: Error) => void } | null = null;
  private readonly relay: (typeof RELAYS)[number];
  private readonly region: number;

  constructor(relay: (typeof RELAYS)[number], region: number) {
    this.relay = relay;
    this.region = region;
  }

  async ask(queries: string[], ms = 60_000): Promise<Tables> {
    const ws = await this.open();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("no answer")), ms);
      const done = <T>(then: (v: T) => void) => (v: T) => (clearTimeout(timer), (this.waiting = null), then(v));
      this.waiting = { resolve: done(resolve), reject: done(reject) };
      ws.send(JSON.stringify({ Subscribe: { query_strings: queries, request_id: 1 } }));
    });
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }

  private fail(e: Error) {
    this.close();
    this.waiting?.reject(e);
  }

  private open(): Promise<WebSocket> {
    if (this.ws) return Promise.resolve(this.ws);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.relay.url(this.region), "v1.json.spacetimedb");
      ws.onopen = () => resolve((this.ws = ws));
      ws.onerror = () => reject(new Error("no connection"));
      ws.onclose = () => this.ws === ws && this.fail(new Error("closed"));
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(String(data).replace(/"(?:[^"\\]|\\.)*"|(?<=[[:,]\s*)\d{16,}(?=\s*[,\]}])/g, (m) => (m[0] === '"' ? m : `"${m}"`)));
        const first = message.InitialSubscription;
        if (message.SubscriptionError) this.waiting?.reject(new Error(String(message.SubscriptionError.error)));
        if (!first) return;
        const out: Tables = new Map();
        for (const t of first.database_update.tables) {
          const rows = t.updates.flatMap((u: { inserts?: string[] }) => u.inserts ?? []).map((r: string | Row) => (typeof r === "string" ? columns(r) : r));
          out.set(t.table_name, [...(out.get(t.table_name) ?? []), ...rows]);
        }
        this.waiting?.resolve(out);
      };
    });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Every one of these lists of queries, on two sockets, each tried again on the other relay. */
async function askAll(first: number, region: number, lists: string[][], each: (t: Tables) => void) {
  const left = [...lists];
  await Promise.all(
    [0, 1].map(async () => {
      let relay = first;
      let asker = new Asker(RELAYS[relay], region);
      for (let list = left.shift(); list; list = left.shift()) {
        for (let tries = 1; ; tries++) {
          try {
            each(await asker.ask(list));
            break;
          } catch (e) {
            if (tries === 8) throw e;
            asker.close();
            await sleep(1500 * tries);
            relay = (relay + 1) % RELAYS.length;
            asker = new Asker(RELAYS[relay], region);
          }
        }
      }
      asker.close();
    }),
  );
}

/** Named by what it holds, so that a browser can keep it for good. */
function keep(name: string, bytes: Buffer): string {
  const file = `${name}-${createHash("sha256").update(bytes).digest("hex").slice(0, 10)}.bin`;
  writeFileSync(OUT + file, gzipSync(bytes, { level: 9 }));
  return file;
}

/** A hundredth of a tile is enough of a place. */
function rounded(p: Places): Places {
  const round = <T extends { e: number; n: number }>(all: T[]): T[] => all.map((x) => ({ ...x, e: Math.round(x.e * 100) / 100, n: Math.round(x.n * 100) / 100 }));
  return { ...p, places: round(p.places), stones: round(p.stones), banks: round(p.banks) };
}

mkdirSync(OUT, { recursive: true });
const started = Date.now();
const say = (text: string) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);
let global: Tables = new Map();
await askAll(0, 0, [["SELECT * FROM region_population_info", "SELECT * FROM world_region_name_state", "SELECT * FROM world_region_state", "SELECT * FROM paving_tile_desc"]], (t) => (global = t));
const rows = (table: string) => global.get(table) ?? [];
const open = [...new Set(rows("region_population_info").map((r) => Number(r[0])))].sort((a, b) => a - b);
const names = new Map(rows("world_region_name_state").map((r) => [Number(r[0]), String(r[1])]));
const pavingNames = new Map(rows("paving_tile_desc").map((r) => [Number(r[0]), String(r[1])]));
const side = Number(rows("world_region_state")[0][7]);
const old: Partial<WorldFile> = existsSync(`${OUT}world.json`) ? JSON.parse(readFileSync(`${OUT}world.json`, "utf8")) : {};
const held = new Map((old.regions ?? []).filter((r) => open.includes(r.id)).map((r) => [r.id, r]));
const only = process.argv.slice(2);
const left = only[0] === "places" ? [] : open.filter((r) => !only.length || only.includes(String(r)));
const cornerOf = (id: number): [number, number] => [((id - 1) % side) * SIZE, Math.floor((id - 1) / side) * SIZE];
const sea = left.length === open.length ? new Sea(open.map(cornerOf)) : null;
let { places = "", sea: chart } = old;
say(`${open.length} regions open; reading ${left.join(", ") || "their places alone"}`);

const write = () => {
  const world: WorldFile = { side, size: SIZE, regions: [...held.values()].sort((a, b) => a.id - b.id), places, sea: chart! };
  writeFileSync(`${OUT}world.json`, `${JSON.stringify(world)}\n`);
};

// A region from each relay at a time, so that neither has all of it to send.
await Promise.all(
  RELAYS.map(async (_, relay) => {
    for (let id = left.shift(); id; id = left.shift()) {
      const [minX, minZ] = [((id - 1) % side) * CHUNKS, Math.floor((id - 1) / side) * CHUNKS];
      const chunks: Row[] = [];
      await askAll(relay, id, Array.from({ length: CHUNKS }, (_, i) => [`SELECT * FROM terrain_chunk_state WHERE chunk_z = ${minZ + i} AND dimension = 1`]), (t) =>
        chunks.push(...(t.get("terrain_chunk_state") ?? [])),
      );
      // In one order, whatever came first: the same ground is the same file.
      chunks.sort((a, b) => Number(a[2]) - Number(b[2]) || Number(a[1]) - Number(b[1]));
      const land = terrain(chunks, minX, minZ);
      sea?.add(chunks);
      say(`${names.get(id)} (${id}): ${chunks.length} chunks, ${land.palette.length} colours`);
      const [places, kinds]: [Row[], Row[]] = [[], []];
      const bands = Array.from({ length: 32 }, (_, i) => [0, 1].map((k) => minZ * PAVED + (CHUNKS * PAVED * (i + k)) / 32));
      const where = ([from, until]: number[]) => `WHERE location_state.z >= ${from} AND location_state.z < ${until} AND location_state.dimension = 1`;
      await askAll(
        relay,
        id,
        bands.map((b) => [
          `SELECT location_state.* FROM location_state JOIN paved_tile_state ON location_state.entity_id = paved_tile_state.entity_id ${where(b)}`,
          `SELECT paved_tile_state.* FROM paved_tile_state JOIN location_state ON paved_tile_state.entity_id = location_state.entity_id ${where(b)}`,
        ]),
        (t) => {
          for (const r of t.get("location_state") ?? []) places.push(r);
          for (const r of t.get("paved_tile_state") ?? []) kinds.push(r);
        },
      );
      places.sort((a, b) => Number(a[3]) - Number(b[3]) || Number(a[2]) - Number(b[2]) || (String(a[0]) < String(b[0]) ? -1 : 1));
      const roads = paving(places, kinds, pavingNames, minX, minZ);
      say(`${names.get(id)} (${id}): ${places.length} small hexes paved in ${roads.chunks} chunks, ${roads.palette.length} colours`);
      held.set(id, {
        id,
        name: names.get(id) ?? `Region ${id}`,
        made: new Date().toISOString(),
        terrain: keep(`terrain-${id}`, land.bytes),
        palette: land.palette,
        paving: keep(`paving-${id}`, roads.bytes),
        paved: roads.chunks,
        pavingPalette: roads.palette,
      });
    }
  }),
);
if (sea) {
  const { cols, rows, col0, row0 } = sea;
  chart = { file: keep("sea", sea.bytes()), cols, rows, col0, row0 };
}

// The places of every region, for whoever comes for the first time; the page reads them anew from close by.
const shapes = await shapesFor(moduleOf(open[0]), PLACE_TABLES);
const all: Record<number, Places> = {};
for (const id of open) {
  await askAll(0, id, [PLACE_QUERIES], (t) => {
    const tables = [...t].map(([table, inserts]) => ({ table, inserts, deletes: [] }));
    all[id] = rounded(readPlaces(id, shapes, tables).places);
  });
  say(`${names.get(id)} (${id}): ${all[id].places.length} places`);
}
places = keep("places", Buffer.from(JSON.stringify({ made: Date.now(), regions: all })));
write();
const used = new Set(["world.json", places, chart?.file, ...[...held.values()].flatMap((r) => [r.terrain, r.paving])]);
for (const f of readdirSync(OUT)) if (!used.has(f)) rmSync(OUT + f);
say("done");
process.exit();
