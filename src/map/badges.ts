// The places' badges: a white glyph (Material Symbols, Apache 2.0) on a disc of the kind's colour, all in one call from one
// small picture.

import type { Camera } from "./camera.ts";
import { Program, type GL } from "./gl.ts";
import { ROW } from "./hex.ts";
import { INK } from "./look.ts";
import type { PlaceKind } from "./messages.ts";

export type Badge = PlaceKind | "bank" | "far" | "stand" | "warp" | "market";

export interface BadgeLook {
  name: string;
  colour: string;
  glyph: string;
  /** 24 for a glyph drawn on a square of 24, else 960 with its middle at (480, -480). */
  box?: 24;
  ink?: string;
}

const STONE =
  "M480-200Q339-304 269.5-402T200-594q0-71 25.5-124.5T291-808q40-36 90-54t99-18q49 0 99 18t90 54q40 36 65.5 89.5T760-594q0 94-69.5 192T480-200Zm0-320q33 0 56.5-23.5T560-600q0-33-23.5-56.5T480-680q-33 0-56.5 23.5T400-600q0 33 23.5 56.5T480-520ZM200-80v-80h560v80H200Z";

/** In the order they are drawn, the last over the rest. */
export const BADGES: Record<Badge, BadgeLook> = {
  cave: { name: "Caves", colour: "#6d4c41", glyph: "m40-240 240-320 180 240h101L410-520l150-200 360 480H40Z" },
  watchtower: { name: "Watchtowers", colour: "#546e7a", glyph: "M480-80q-139-35-229.5-159.5T160-516v-244l320-120 320 120v244q0 152-90.5 276.5T480-80Z" },
  claim: { name: "Claims", colour: "#ffb300", glyph: "M160-120v-480l320-240 320 240v480H560v-280H400v280H160Z" },
  dungeon: {
    name: "Dungeons",
    colour: "#e53935",
    glyph:
      "M420-330h120l-60-120-60 120Zm-80-110q33 0 56.5-23.5T420-520q0-33-23.5-56.5T340-600q-33 0-56.5 23.5T260-520q0 33 23.5 56.5T340-440Zm280 0q33 0 56.5-23.5T700-520q0-33-23.5-56.5T620-600q-33 0-56.5 23.5T540-520q0 33 23.5 56.5T620-440ZM240-80v-170q-39-17-68.5-45.5t-50-64.5q-20.5-36-31-77T80-520q0-158 112-259t288-101q176 0 288 101t112 259q0 42-10.5 83t-31 77q-20.5 36-50 64.5T720-250v170H600v-80h-80v80h-80v-80h-80v80H240Z",
  },
  temple: {
    name: "Temples",
    colour: "#8e24aa",
    glyph:
      "m330-720 150-200 150 200H330Zm-90 160v-46q-52-13-86-55t-34-98h80q0 32 23.5 55.5T279-680h402q32 0 55.5-23.5T760-759h80q0 56-34 98t-86 55v46H240ZM160-80v-366q-52-13-86-55t-34-98h80q0 32 23.5 55.5T199-520h562q32 0 55.5-23.5T840-599h80q0 56-34 98t-86 55v366H520v-160q0-17-11.5-28.5T480-280q-17 0-28.5 11.5T440-240v160H160Z",
  },
  ruins: {
    name: "Ruined cities",
    colour: "#8d6e63",
    glyph:
      "M40-120v-480h80v80h80v-320h80v80h80v-80h80v80h80v-80h80v80h80v-80h80v320h80v-80h80v480H560v-120q0-33-23.5-56.5T480-320q-33 0-56.5 23.5T400-240v120H40Zm320-360h80v-120h-80v120Zm160 0h80v-120h-80v120Z",
  },
  event: {
    name: "World events",
    colour: "#00acc1",
    box: 24,
    glyph: "m19 9-1.25-2.75L15 5l2.75-1.25L19 1l1.25 2.75L23 5l-2.75 1.25Zm0 14-1.25-2.75L15 19l2.75-1.25L19 15l1.25 2.75L23 19l-2.75 1.25ZM9 20l-2.5-5.5L1 12l5.5-2.5L9 4l2.5 5.5L17 12l-5.5 2.5Z",
  },
  tree: { name: "Maker's Trees", colour: "#43a047", glyph: "M558-80H402v-160H120l160-240h-80l280-400 280 400h-80l160 240H558v160Z" },
  bank: {
    name: "Regional banks",
    colour: "#d81b60",
    glyph: "M200-280v-280h80v280h-80Zm240 0v-280h80v280h-80ZM80-120v-80h800v80H80Zm600-160v-280h80v280h-80ZM80-640v-80l400-200 400 200v80H80Z",
  },
  far: { name: "Departure only", colour: "#757575", glyph: STONE },
  stand: { name: "Stand on its claim once", colour: "#fdd835", ink: "#101418", glyph: STONE },
  warp: { name: "Warp there", colour: "#00c853", glyph: STONE },
  market: {
    name: "Markets",
    colour: "#d81b60",
    glyph:
      "M841-518v318q0 33-23.5 56.5T761-120H201q-33 0-56.5-23.5T121-200v-318q-23-21-35.5-54t-.5-72l42-136q8-26 28.5-43t47.5-17h556q27 0 47 16.5t29 43.5l42 136q12 39-.5 71T841-518Zm-272-42q27 0 41-18.5t11-41.5l-22-140h-78v148q0 21 14 36.5t34 15.5Zm-180 0q23 0 37.5-15.5T441-612v-148h-78l-22 140q-4 24 10.5 42t37.5 18Zm-178 0q18 0 31.5-13t16.5-33l22-154h-78l-40 134q-6 20 6.5 43t41.5 23Zm540 0q29 0 42-23t6-43l-42-134h-76l22 154q3 20 16.5 33t31.5 13Z",
  },
};
const ORDER = Object.keys(BADGES) as Badge[];
/** A market town's badge, against the others'. */
export const LARGEST = 1.3;

const VERTEX = `
layout(location = 0) in vec4 aSpot;
uniform vec2 uView;
uniform vec2 uCentre;
uniform float uScale;
uniform float uSize;
out vec2 vAt;
flat out int vBadge;
void main() {
  vec2 px = floor((aSpot.xy - uCentre) * vec2(uScale, uScale * ${ROW}) + .5);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float size = floor(uSize * aSpot.w + .5);
  vAt = vec2(corner.x, 1. - corner.y);
  vBadge = int(aSpot.z);
  gl_Position = vec4((px + (corner - .5) * size) / uView * 2., 0., 1.);
}`;

const FRAGMENT = `
in vec2 vAt;
flat in int vBadge;
uniform sampler2D uPicture;
out vec4 colour;
void main() { colour = texture(uPicture, vec2((float(vBadge) + vAt.x) / ${ORDER.length}., vAt.y)); }`;

/** One badge on a canvas, this many pixels across. */
export function drawBadge(to: CanvasRenderingContext2D, badge: Badge, x: number, size: number, rim: number) {
  const { colour, glyph, box, ink = "#ffffff" } = BADGES[badge];
  const disc = (r: number, fill: string) => {
    to.fillStyle = fill;
    to.beginPath();
    to.arc(x + size / 2, size / 2, r, 0, 2 * Math.PI);
    to.fill();
  };
  disc(size / 2, INK);
  disc(size / 2 - rim, colour);
  const s = (size * 0.62) / (box ?? 960);
  to.save();
  to.translate(x + size / 2, size / 2);
  to.scale(s, s);
  if (box) to.translate(-12, -12);
  else to.translate(-480, 480);
  to.fillStyle = ink;
  to.fill(new Path2D(glyph));
  to.restore();
}

export class BadgeDrawing {
  private readonly program: Program;
  private readonly picture: WebGLTexture;
  private readonly buffer: WebGLBuffer;
  private readonly array: WebGLVertexArrayObject;
  private count = 0;
  private drawn = 0;

  constructor(private readonly gl: GL) {
    this.program = new Program(gl, VERTEX, FRAGMENT);
    this.picture = gl.createTexture();
    this.buffer = gl.createBuffer();
    this.array = gl.createVertexArray();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 1);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  set(spots: { badge: Badge; e: number; n: number; size: number }[]) {
    const { gl } = this;
    const sorted = spots.map((s) => [s.e, s.n, ORDER.indexOf(s.badge), s.size]).sort((a, b) => a[2] - b[2] || b[1] - a[1]);
    this.count = sorted.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sorted.flat()), gl.STATIC_DRAW);
  }

  /** Drawn once at the largest a badge gets. */
  private paint(size: number, rim: number) {
    if (this.drawn === size) return;
    this.drawn = size;
    const { gl } = this;
    const canvas = document.createElement("canvas");
    canvas.width = size * ORDER.length;
    canvas.height = size;
    const to = canvas.getContext("2d")!;
    ORDER.forEach((badge, i) => drawBadge(to, badge, i * size, size, rim));
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }

  draw(camera: Camera, dpr: number, size: number, rim: number) {
    if (!this.count) return;
    const { gl, program } = this;
    program.use();
    gl.activeTexture(gl.TEXTURE0);
    this.paint(Math.ceil(size * LARGEST), rim * LARGEST);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.uniform1i(program.at("uPicture"), 0);
    gl.uniform2f(program.at("uView"), gl.canvas.width, gl.canvas.height);
    gl.uniform2f(program.at("uCentre"), camera.e, camera.n);
    gl.uniform1f(program.at("uScale"), camera.scale * dpr);
    gl.uniform1f(program.at("uSize"), size);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
  }
}
