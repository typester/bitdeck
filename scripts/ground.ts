// The map's ground as bytes: a region's terrain, and the roads and squares paved on it, which src/map/ground.ts draws; and
// the sea of them all, for the ways by sea (crates/sail).

/** Tiles a chunk, chunks a region, small hexes a tile, each way. */
export const [CHUNK, CHUNKS, SMALL] = [32, 80, 3];
export const SIZE = CHUNK * CHUNKS;
/** Small hexes a chunk. */
export const PAVED = CHUNK * SMALL;

export type Row = unknown[];

const UNKNOWN = 0x1b3550;
const BIOMES: Record<number, number> = {
  0: 0x8a8a8a, // Dev
  1: 0x5e8c3f, // Calm Forest
  2: 0x3c6b45, // Pine Woods
  3: 0xe6ecf0, // Snowy Peaks
  4: 0xa9c265, // Breezy Grasslands
  5: 0xbe7b37, // Autumn Forest
  6: 0x93a893, // Misty Tundra
  7: 0xd8c07d, // Desert Wasteland
  8: 0x66733f, // Swamp
  9: 0x9d978d, // Rocky Garden
  10: 0x2d5e8e, // Open Ocean
  11: 0x88c670, // Safe Meadows
  12: 0x5c524a, // Cave
  13: 0x2f7f4f, // Jungle
  14: 0x47806f, // Sapwoods
  15: 0xe6d7a6, // Deserted Beach
  16: 0x3f9a45, // Tropical Canopy
  17: 0x5e4b48, // Volcanic Crag
  18: 0x244f7b, // Uncharted Ocean
};

const part = (c: number, shift: number) => (c >>> shift) & 255;
const rgb = (r: number, g: number, b: number) => (Math.trunc(r) << 16) | (Math.trunc(g) << 8) | Math.trunc(b);

/** Up to four biomes a byte each, their weights in the other number the same way. */
export function landColour(biomes: number, density: number): number {
  let [r, g, b, all] = [0, 0, 0, 0];
  for (let shift = 0; shift < 32; shift += 8) {
    const weight = part(density, shift);
    if (!weight) continue;
    const c = BIOMES[part(biomes, shift)] ?? BIOMES[0];
    r += weight * part(c, 16);
    g += weight * part(c, 8);
    b += weight * part(c, 0);
    all += weight;
  }
  return all ? rgb(r / all, g / all, b / all) : (BIOMES[biomes & 255] ?? BIOMES[0]);
}

/** The deeper the darker. By `SurfaceType`: Ground 0, Lake 1, River 2, Ocean 3, OceanBiome 4, Swamp 5. */
export function waterColour(type: number, depth: number): number {
  const [shallow, deep, full] =
    type === 3 || type === 4 ? [0x5e9bcb, 0x1c4a78, 20] : type === 5 ? [0x74917c, 0x4a6a62, 6] : [0x6baed9, 0x2d6a9e, 10];
  const t = Math.min(depth / full, 1);
  const mix = (shift: number) => part(shallow, shift) + (part(deep, shift) - part(shallow, shift)) * t;
  return rgb(mix(16), mix(8), mix(0));
}

function nearest(palette: number[], c: number): number {
  const far = (p: number) => [16, 8, 0].reduce((sum, s) => sum + (part(p, s) - part(c, s)) ** 2, 0);
  return palette.reduce((best, p, i) => (i && far(p) < far(palette[best]) ? i : best), 1);
}

/** Rows of `terrain_chunk_state`, a cell a tile: a byte a tile for its colour in the palette, row after row from the south. */
export function terrain(chunks: Row[], minX: number, minZ: number): { bytes: Buffer; palette: number[] } {
  const bytes = Buffer.alloc(SIZE * SIZE);
  const palette = [UNKNOWN];
  const places = new Map([[UNKNOWN, 0]]);
  for (const row of chunks) {
    const [, x, z, , biomes, density, elevations, levels, kinds] = row as [unknown, number, number, unknown, number[], number[], number[], number[], string];
    const water = Buffer.from(kinds.replace(/^0x/, ""), "hex");
    for (let cell = 0; cell < CHUNK * CHUNK; cell++) {
      // Under water where the water stands higher than the ground.
      const depth = levels[cell] - elevations[cell];
      const c = depth > 0 ? waterColour(water[cell], depth) : landColour(biomes[cell], density[cell]);
      let at = places.get(c);
      if (at === undefined) {
        at = palette.length < 256 ? palette.push(c) - 1 : nearest(palette, c);
        places.set(c, at);
      }
      bytes[((z - minZ) * CHUNK + Math.floor(cell / CHUNK)) * SIZE + (x - minX) * CHUNK + (cell % CHUNK)] = at;
    }
  }
  return { bytes, palette };
}

// The paving's colours, by its name.
const MATERIALS: [string, number][] = [
  ["gilded", 0xd4af37],
  ["stone tile", 0xc9c6c0],
  ["cobblestone", 0x9c9893],
  ["gravel", 0xb3a994],
  ["brick", 0xa0522d],
  ["fertile", 0x5a4132],
  ["dirt", 0x8b6b4a],
  ["plank", 0x9a7650],
  ["wood", 0x9a7650],
  ["hay", 0xd8c070],
  ["ruins", 0x8e8c84],
];
const TINTS: [string, number][] = [["(orange)", 0xe0803a], ["(green)", 0x5f9e4f], ["(blue)", 0x4f7fbf], ["(purple)", 0x8e6cc9]];

export function pavingColour(name: string): number {
  const has = ([word]: [string, number]) => name.toLowerCase().includes(word);
  const material = MATERIALS.find(has)?.[1] ?? 0xa5a29c;
  const tint = TINTS.find(has)?.[1];
  if (tint === undefined) return material;
  const mix = (shift: number) => Math.round(part(material, shift) * 0.55 + part(tint, shift) * 0.45);
  return rgb(mix(16), mix(8), mix(0));
}

/**
 * Rows of `location_state` and `paved_tile_state`: the paved chunks alone, their places first (two bytes each: row times
 * chunks a region, plus column), then each one's small hexes, a byte for the colour's place in the palette plus one.
 */
export function paving(places: Row[], tiles: Row[], names: Map<number, string>, minX: number, minZ: number): { bytes: Buffer; palette: number[]; chunks: number } {
  const kindOf = new Map(tiles.map((r) => [String(r[0]), Number(r[1])]));
  const palette: number[] = [];
  const colours = new Map<number, number>();
  const chunks = new Map<number, Uint8Array>();
  for (const r of places) {
    const kind = kindOf.get(String(r[0]));
    const [x, z] = [Number(r[2]), Number(r[3])];
    const [cx, cz] = [Math.floor(x / PAVED) - minX, Math.floor(z / PAVED) - minZ];
    if (kind === undefined || cx < 0 || cz < 0 || cx >= CHUNKS || cz >= CHUNKS) continue;
    let at = colours.get(kind);
    if (at === undefined) {
      const c = pavingColour(names.get(kind) ?? "");
      at = palette.indexOf(c) + 1 || palette.push(c);
      colours.set(kind, at);
    }
    const key = cz * CHUNKS + cx;
    let chunk = chunks.get(key);
    if (!chunk) chunks.set(key, (chunk = new Uint8Array(PAVED * PAVED)));
    chunk[(z % PAVED) * PAVED + (x % PAVED)] = at;
  }
  const keys = [...chunks.keys()].sort((a, b) => a - b);
  const bytes = Buffer.concat([new Uint8Array(new Uint16Array(keys).buffer), ...keys.map((k) => chunks.get(k)!)]);
  return { bytes, palette, chunks: keys.length };
}

/** `SurfaceType`: by the coasts, and in the open, where most boats are quicker. */
const [OCEAN, OPEN_OCEAN] = [3, 4];
/** A cell of the sea's chart is this many tiles wide, and square in the world: a tile's row is lower than it is wide. */
const [WIDE, HIGH] = [4, 8 / Math.sqrt(3)];

/** The sea, cell by cell: 0 none, 1 ocean, 2 open ocean. A cell with a tile in it that is no sea is none. */
export class Sea {
  readonly col0: number;
  readonly row0: number;
  readonly cols: number;
  readonly rows: number;
  /** By bits: some ocean in it, some open ocean, something else. */
  private readonly has: Uint8Array;

  /** Of the regions with these corners, in tiles. */
  constructor(corners: [e: number, n: number][]) {
    const [es, ns] = [corners.map(([e]) => e), corners.map(([, n]) => n)];
    this.col0 = Math.floor(Math.min(...es) / WIDE);
    this.row0 = Math.floor(Math.min(...ns) / HIGH);
    this.cols = Math.ceil((Math.max(...es) + SIZE) / WIDE) - this.col0;
    this.rows = Math.ceil((Math.max(...ns) + SIZE) / HIGH) - this.row0;
    this.has = new Uint8Array(this.cols * this.rows);
  }

  /** Rows of `terrain_chunk_state`. */
  add(chunks: Row[]) {
    for (const [, x, z, , , , elevations, levels, kinds] of chunks as [unknown, number, number, unknown, unknown, unknown, number[], number[], string][]) {
      const water = Buffer.from(kinds.replace(/^0x/, ""), "hex");
      for (let cell = 0; cell < CHUNK * CHUNK; cell++) {
        const [e, n] = [x * CHUNK + (cell % CHUNK), z * CHUNK + Math.floor(cell / CHUNK)];
        const kind = levels[cell] > elevations[cell] ? water[cell] : 0;
        this.has[(Math.floor(n / HIGH) - this.row0) * this.cols + Math.floor(e / WIDE) - this.col0] |= kind === OCEAN ? 1 : kind === OPEN_OCEAN ? 2 : 4;
      }
    }
  }

  /** Two bits a cell, row by row from the south. */
  bytes(): Buffer {
    const packed = Buffer.alloc(Math.ceil(this.has.length / 4));
    this.has.forEach((has, i) => (packed[i >> 2] |= (has & 4 ? 0 : has & 1 ? 1 : has & 2 ? 2 : 0) << ((i & 3) * 2)));
    return packed;
  }
}
