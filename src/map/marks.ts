// The marks over the ground: a small shape each, all of a kind in one call. Where one is along its way is worked out on
// the graphics card, so that thousands can glide.

import type { Camera } from "./camera.ts";
import { Program, rgb, type GL } from "./gl.ts";
import { ROW } from "./hex.ts";
import { SHAPES, type Shape } from "./look.ts";
import { STRIDE, type Layer, type Marks, type Run } from "./messages.ts";

const VERTEX = `
layout(location = 0) in vec4 aPath;
layout(location = 1) in vec2 aTime;
uniform vec2 uView;
uniform vec2 uCentre;
uniform float uScale;
uniform float uSize;
uniform float uNow;
out vec2 vAt;
void main() {
  float t = aTime.y <= 0. ? 1. : clamp((uNow - aTime.x) / aTime.y, 0., 1.);
  vec2 px = (mix(aPath.xy, aPath.zw, t) - uCentre) * vec2(uScale, uScale * ${ROW});
  vAt = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (uSize * .5 + 1.);
  gl_Position = vec4((px + vAt) / uView * 2., 0., 1.);
}`;

// Each shape fits in a circle as wide as the size. How far a point is from its edge, in pixels, less than 0 inside.
const FRAGMENT = `
in vec2 vAt;
uniform int uShape;
uniform float uSize;
uniform float uRim;
uniform vec3 uFill;
uniform vec3 uInk;
out vec4 colour;
void main() {
  float r = uSize * .5, d;
  if (uShape == 0) d = length(vAt) - r;
  else if (uShape == 1) d = max(abs(vAt.x), abs(vAt.y)) - r * sqrt(.5);
  else if (uShape == 2) d = max(-vAt.y, abs(vAt.x) * ${ROW} + vAt.y * .5) - r * .5;
  else d = (abs(vAt.x) + abs(vAt.y) - r) * sqrt(.5);
  float a = clamp(.5 - d, 0., 1.);
  colour = vec4(mix(uInk, uFill, clamp(.5 - d - uRim, 0., 1.)) * a, a);
}`;

const BYTES = 4;

export interface MarkLook {
  shape: Shape;
  /** In the screen's own pixels, as the rim. */
  size: number;
  rim: number;
  fill: string;
  ink: string;
}

interface Held {
  buffer: WebGLBuffer;
  array: WebGLVertexArrayObject;
  runs: Map<number, Run>;
}

export class MarkDrawing {
  private readonly program: Program;
  private readonly layers = new Map<Layer, Map<number, Held>>();

  constructor(private readonly gl: GL) {
    this.program = new Program(gl, VERTEX, FRAGMENT);
  }

  set(layer: Layer, region: number, marks: Marks | undefined) {
    const { gl } = this;
    let regions = this.layers.get(layer);
    if (!regions) this.layers.set(layer, (regions = new Map()));
    let held = regions.get(region);
    if (!marks) {
      if (held) {
        gl.deleteBuffer(held.buffer);
        gl.deleteVertexArray(held.array);
      }
      regions.delete(region);
      return;
    }
    if (!held) {
      held = { buffer: gl.createBuffer(), array: gl.createVertexArray(), runs: new Map() };
      regions.set(region, held);
      gl.bindVertexArray(held.array);
      for (const at of [0, 1]) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribDivisor(at, 1);
      }
      gl.bindVertexArray(null);
    }
    held.runs = new Map(marks.runs.map((run) => [run[0], run]));
    gl.bindBuffer(gl.ARRAY_BUFFER, held.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, marks.data, gl.DYNAMIC_DRAW);
  }

  begin(camera: Camera, dpr: number, now: number) {
    const { gl, program } = this;
    program.use();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(program.at("uView"), gl.canvas.width, gl.canvas.height);
    gl.uniform2f(program.at("uCentre"), camera.e, camera.n);
    gl.uniform1f(program.at("uScale"), camera.scale * dpr);
    gl.uniform1f(program.at("uNow"), now);
  }

  /** Every region's marks of these kinds. */
  draw(layer: Layer, kinds: number[], look: MarkLook) {
    const { gl, program } = this;
    gl.uniform1i(program.at("uShape"), SHAPES.indexOf(look.shape));
    gl.uniform1f(program.at("uSize"), look.size);
    gl.uniform1f(program.at("uRim"), look.rim);
    gl.uniform3f(program.at("uFill"), ...rgb(look.fill));
    gl.uniform3f(program.at("uInk"), ...rgb(look.ink));
    for (const { buffer, array, runs } of this.layers.get(layer)?.values() ?? []) {
      const here = kinds.flatMap((k) => (runs.has(k) ? [runs.get(k)!] : []));
      if (!here.length) continue;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const [, first, count] of here) {
        const from = first * STRIDE * BYTES;
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, STRIDE * BYTES, from);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE * BYTES, from + 4 * BYTES);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    }
    gl.bindVertexArray(null);
  }
}
