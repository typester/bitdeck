// The ground of the whole world in one pass: each pixel finds its hexagon, that tile's colour, and the paving of the small
// hex under it. The files are made by scripts/world.ts, whose ground.ts says what is in them.

import { unpacked, WORLD } from "./files.ts";
import { Program, texture, type GL } from "./gl.ts";
import { gridAlpha, lodFor, ROW } from "./hex.ts";
import type { Camera } from "./camera.ts";

export interface RegionFile {
  id: number;
  name: string;
  /** When its ground was read. */
  made: string;
  terrain: string;
  palette: number[];
  paving: string;
  paved: number;
  pavingPalette: number[];
}

export interface WorldFile {
  /** Regions a side of the world's square, and tiles a side of a region. */
  side: number;
  size: number;
  regions: RegionFile[];
  /** The file with every region's places. */
  places: string;
  /** The sea's chart for the ways by sea, and which of the world's cells it has (crates/sail). */
  sea: { file: string; cols: number; rows: number; col0: number; row0: number };
}

export const regionName = (world: WorldFile | null, id: number): string => world?.regions.find((r) => r.id === id)?.name ?? `Region ${id}`;

export interface Look {
  paving: boolean;
  grid: boolean;
}

/** Small hexes a side of a chunk, and paved chunks a side of each of their pictures: Firefox takes none past 8192. */
const [PAVED, ACROSS] = [96, 32];

export async function loadWorld(): Promise<WorldFile> {
  const response = await fetch(WORLD);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as WorldFile;
}

const VERTEX = `
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const FRAGMENT = `
precision highp usampler2D;
precision highp usampler2DArray;
uniform usampler2DArray uColour;
uniform sampler2D uPalette;
uniform usampler2D uChunks;
uniform usampler2DArray uPaving;
uniform sampler2D uPavingPalette;
uniform int uLayer[64];
uniform int uSide;
uniform int uSize;
uniform vec2 uView;
/** The tile the sums are made from, an even row of the hexagons drawn, and the view's middle from it. */
uniform ivec2 uBase;
uniform vec2 uAt;
uniform float uScale;
uniform float uLod;
uniform float uGrid;
uniform float uLine;
uniform bool uPave;
out vec4 colour;

const float ROW = ${ROW};

/** The hexagon (column, row) a point lies in. The axis to correct is chosen by step and mix: a PowerVR loses what an if assigns. */
ivec2 hexAt(vec2 p) {
  float x = p.x - p.y * .5, z = p.y, y = -x - z;
  float rx = floor(x + .5), ry = floor(y + .5), rz = floor(z + .5);
  float dx = abs(rx - x), dy = abs(ry - y), dz = abs(rz - z);
  float fixX = step(dy, dx) * step(dz, dx);
  float fixZ = (1. - fixX) * (1. - step(dz, dy));
  float row = mix(rz, -rx - ry, fixZ);
  return ivec2(int(floor(mix(rx, -ry - rz, fixX) + (row - mod(row, 2.)) * .5 + .5)), int(floor(row + .5)));
}

/** The place of a tile's region among the textures' layers; -1 where there is no world. */
int layerOf(ivec2 t) {
  ivec2 r = t / uSize;
  if (t.x < 0 || t.y < 0 || r.x >= uSide || r.y >= uSide) return -1;
  return uLayer[r.y * uSide + r.x];
}

int regionOf(ivec2 t) {
  if (t.x < 0 || t.y < 0 || t.x >= uSide * uSize || t.y >= uSide * uSize) return -1;
  return t.y / uSize * uSide + t.x / uSize;
}

void main() {
  vec2 p = uAt + (gl_FragCoord.xy - uView * .5) / vec2(uScale, uScale * ROW);
  int lod = int(uLod);
  ivec2 big = hexAt(p / uLod);
  int odd = big.y & 1;
  ivec2 t = (lod == 1 ? big : hexAt((vec2(big) + vec2(.5 * float(odd), 0.)) * uLod)) + uBase;
  int layer = layerOf(t);
  vec3 c = vec3(.106, .208, .314);
  if (layer >= 0) {
    ivec3 at = ivec3(t % uSize, layer);
    c = texelFetch(uPalette, ivec2(int(texelFetch(uColour, at, 0).r), layer), 0).rgb;
    if (uPave && lod == 1) {
      ivec2 small = hexAt(p * 3.) + uBase * 3;
      ivec2 chunk = small / ${PAVED};
      int slot = int(texelFetch(uChunks, chunk, 0).r) - 1;
      if (slot >= 0) {
        ivec2 in_ = small - chunk * ${PAVED};
        ivec2 spot = ivec2(slot % ${ACROSS}, slot / ${ACROSS} % ${ACROSS}) * ${PAVED} + in_;
        int kind = int(texelFetch(uPaving, ivec3(spot, slot / ${ACROSS * ACROSS}), 0).r);
        if (kind > 0) c = mix(c, texelFetch(uPavingPalette, ivec2(kind - 1, max(layerOf(small / 3), 0)), 0).rgb, .9);
      }
    }
  }
  // From the hexagon's middle, in its own widths.
  vec2 d = vec2(p.x / uLod - float(big.x) - .5 * float(odd), (p.y / uLod - float(big.y)) * ROW);
  float px = uScale * uLod;
  float east = d.x, up = .5 * d.x + ROW * d.y, down = .5 * d.x - ROW * d.y;
  if (uGrid > 0. && layer >= 0) {
    float edge = .5 - max(abs(east), max(abs(up), abs(down)));
    c *= 1. - (1. - smoothstep(.35 / px, 1.35 / px, edge)) * uGrid;
  }
  // Between regions, where the game stops to load the next: along the tiles close in, straight further out.
  float border = 1e6;
  if (lod == 1 && uScale > uLine * 2.) {
    int here = regionOf(t);
    ivec2 next = t + ivec2(east > 0. ? 1 : -1, 0);
    if (regionOf(next) != here) border = min(border, .5 - abs(east));
    next = t + ivec2((up > 0. ? 0 : -1) + odd, up > 0. ? 1 : -1);
    if (regionOf(next) != here) border = min(border, .5 - abs(up));
    next = t + ivec2((down > 0. ? 0 : -1) + odd, down > 0. ? -1 : 1);
    if (regionOf(next) != here) border = min(border, .5 - abs(down));
    border *= px;
  } else {
    vec2 w = p + vec2(uBase % uSize) + vec2(.25, .5);
    vec2 off = abs(w - floor(w / float(uSize) + .5) * float(uSize)) * vec2(1., ROW) * uScale;
    ivec2 by = ivec2(ceil(uLine / uScale)) + lod;
    if (layerOf(t + ivec2(by.x, 0)) >= 0 || layerOf(t - ivec2(by.x, 0)) >= 0) border = off.x;
    if (layerOf(t + ivec2(0, by.y)) >= 0 || layerOf(t - ivec2(0, by.y)) >= 0) border = min(border, off.y);
  }
  c = mix(c, vec3(.039, .055, .098), .55 * (1. - smoothstep(uLine * .5 - .5, uLine * .5 + .5, border)));
  colour = vec4(c, 1.);
}`;

export class Ground {
  private readonly program: Program;
  private readonly textures: Record<"uColour" | "uPalette" | "uChunks" | "uPaving" | "uPavingPalette", [number, WebGLTexture]>;
  private readonly layers: Int32Array;

  constructor(
    private readonly gl: GL,
    private readonly world: WorldFile,
    private readonly changed: () => void,
  ) {
    this.program = new Program(gl, VERTEX, FRAGMENT);
    const { side, size, regions } = world;
    this.layers = new Int32Array(64).fill(-1);
    const paved = regions.reduce((sum, r) => sum + r.paved, 0);
    const [flat, deep] = [gl.TEXTURE_2D, gl.TEXTURE_2D_ARRAY];
    const chunks = (side * size) / 32;
    this.textures = {
      uColour: [deep, texture(gl, deep, [size, size, regions.length], gl.R8UI)],
      uPalette: [flat, texture(gl, flat, [256, regions.length], gl.RGBA8)],
      uChunks: [flat, texture(gl, flat, [chunks, chunks], gl.R16UI)],
      uPaving: [deep, texture(gl, deep, [ACROSS * PAVED, ACROSS * PAVED, Math.max(1, Math.ceil(paved / ACROSS ** 2))], gl.R8UI)],
      uPavingPalette: [flat, texture(gl, flat, [256, regions.length], gl.RGBA8)],
    };
  }

  /** The nearest region whole, then the others' terrain, then their paving, a few at a time. */
  async load(nearest: number[]) {
    const { regions } = this.world;
    const sorted = [...regions].sort((a, b) => nearest.indexOf(a.id) - nearest.indexOf(b.id));
    let slot = 0;
    const slots = new Map(regions.map((r) => [r, (slot += r.paved) - r.paved]));
    const terrain = (r: RegionFile) => () => this.terrain(r, regions.indexOf(r));
    const paving = (r: RegionFile) => () => this.paving(r, regions.indexOf(r), slots.get(r)!);
    const [first, ...others] = sorted;
    const steps = [terrain(first), paving(first), ...others.map(terrain), ...others.map(paving)];
    const next = async () => {
      for (let step = steps.shift(); step; step = steps.shift()) await step();
    };
    await Promise.all([next(), next(), next()]);
  }

  /** Whether a region's terrain is there. */
  has(id: number): boolean {
    return this.layers[id - 1] >= 0;
  }

  free() {
    for (const [, t] of Object.values(this.textures)) this.gl.deleteTexture(t);
  }

  private palette(name: "uPalette" | "uPavingPalette", layer: number, colours: number[]) {
    const { gl } = this;
    const bytes = new Uint8Array(256 * 4).fill(255);
    colours.forEach((c, i) => bytes.set([c >> 16, (c >> 8) & 255, c & 255], i * 4));
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name][1]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, layer, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }

  private async terrain(r: RegionFile, layer: number) {
    const { gl } = this;
    const { side, size } = this.world;
    const bytes = new Uint8Array(await unpacked(r.terrain));
    if (gl.isContextLost()) return;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.palette("uPalette", layer, r.palette);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.textures.uColour[1]);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RED_INTEGER, gl.UNSIGNED_BYTE, bytes);
    this.layers[Math.floor((r.id - 1) / side) * side + ((r.id - 1) % side)] = layer;
    this.changed();
  }

  private async paving(r: RegionFile, layer: number, first: number) {
    const { gl } = this;
    const { side, size } = this.world;
    const across = size / 32;
    if (!r.paved) return;
    const bytes = new Uint8Array(await unpacked(r.paving));
    if (gl.isContextLost()) return;
    const keys = new Uint16Array(bytes.buffer, 0, r.paved);
    const chunks = new Uint16Array(across * across);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.palette("uPavingPalette", layer, r.pavingPalette);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.textures.uPaving[1]);
    keys.forEach((key, i) => {
      const slot = first + i;
      chunks[key] = slot + 1;
      const [x, y, z] = [slot % ACROSS, Math.floor(slot / ACROSS) % ACROSS, Math.floor(slot / ACROSS ** 2)];
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x * PAVED, y * PAVED, z, PAVED, PAVED, 1, gl.RED_INTEGER, gl.UNSIGNED_BYTE, bytes, keys.byteLength + i * PAVED * PAVED);
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.uChunks[1]);
    const [x, y] = [((r.id - 1) % side) * across, Math.floor((r.id - 1) / side) * across];
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, across, across, gl.RED_INTEGER, gl.UNSIGNED_SHORT, chunks);
    this.changed();
  }

  draw(camera: Camera, look: Look, dpr: number) {
    const { gl, program } = this;
    const { width, height } = gl.canvas;
    const scale = camera.scale * dpr;
    const lod = lodFor(scale);
    const base = [Math.floor(camera.e / lod) * lod, Math.floor(camera.n / (2 * lod)) * 2 * lod];
    program.use();
    Object.entries(this.textures).forEach(([name, [target, t]], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      gl.uniform1i(program.at(name), unit);
    });
    gl.uniform1iv(program.at("uLayer"), this.layers);
    gl.uniform1i(program.at("uSide"), this.world.side);
    gl.uniform1i(program.at("uSize"), this.world.size);
    gl.uniform2f(program.at("uView"), width, height);
    gl.uniform2i(program.at("uBase"), base[0], base[1]);
    gl.uniform2f(program.at("uAt"), camera.e - base[0], camera.n - base[1]);
    gl.uniform1f(program.at("uScale"), scale);
    gl.uniform1f(program.at("uLod"), lod);
    gl.uniform1f(program.at("uGrid"), look.grid ? gridAlpha(scale) : 0);
    gl.uniform1f(program.at("uLine"), 2 * dpr);
    gl.uniform1i(program.at("uPave"), look.paving ? 1 : 0);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
