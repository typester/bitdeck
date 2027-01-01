// The upper canvas: region names far out, the wind, the voyage planned, the market towns' names, the characters watched
// with theirs, and the place clicked.

import { toScreen, type Camera, type Size } from "./camera.ts";
import type { WorldFile } from "./ground.ts";
import { AWAY, BOAT, FIGURE, INK, MARK, STAR, type Figure } from "./look.ts";
import type { Square } from "./messages.ts";
import type { Turn } from "#sail/messages.ts";
import type { End, Voyage } from "#sail/sailing.ts";
import { nameOf, same, type Saved } from "./saved.ts";
import type { Status } from "./status.ts";

const [PALE, PALER, PIN] = ["#f5f5f5", "#bdbdbd", "#ff453a"];
/** Region names show from this many pixels a tile out, and the market towns' down to that. */
const [REGIONS, MARKETS] = [0.3, 0.16];
const FONT = '"Nunito Variable", system-ui, sans-serif';

/** The wind at the points of a grid: degrees from east toward north, NaN where there is no sea. */
export interface Winds {
  from: [e: number, n: number];
  step: [e: number, n: number];
  across: number;
  up: number;
  degrees: Float32Array;
}

export interface Over {
  camera: Camera;
  size: Size;
  dpr: number;
  /** Of the marks. */
  marks: number;
  world: WorldFile | null;
  /** The first over the rest, its name before theirs. */
  people: { name: string | null; colour: string; figure?: Figure; status: Status; toward: [number, number] | null }[];
  /** `at`: where the boat is, or sets out. `marked`: each turn is worth a mark. */
  voyage: (Voyage & { at: [number, number] | null; marked: boolean }) | null;
  /** Where the character's boat is bound for. */
  bound: End | null;
  winds: Winds | null;
  /** The places kept, and those a link brought. */
  stars: (Saved & { kept: boolean })[];
  markets: { name: string; e: number; n: number }[];
  square: Square | null;
  pin: { e: number; n: number; empty: boolean } | null;
}

let boat: Path2D[] | null = null;
let star: Path2D | null = null;
const paths = new Map<string, Path2D>();
const pathOf = (d: string): Path2D => paths.get(d) ?? paths.set(d, new Path2D(d)).get(d)!;

export function drawOver(canvas: HTMLCanvasElement, o: Over) {
  const to = canvas.getContext("2d")!;
  const { camera, size } = o;
  to.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
  to.clearRect(0, 0, size.width, size.height);
  const on = (e: number, n: number) => toScreen(camera, size, e, n);
  const inView = ([x, y]: [number, number]) => x > -200 && y > -40 && x < size.width + 200 && y < size.height + 40;

  const text = (words: string, x: number, y: number, px: number, fill: string, align: CanvasTextAlign = "left") => {
    to.font = `800 ${px}px ${FONT}`;
    to.textAlign = align;
    to.textBaseline = "middle";
    to.lineJoin = "round";
    to.lineWidth = 3.5;
    to.strokeStyle = INK;
    to.strokeText(words, x, y);
    to.fillStyle = fill;
    to.fillText(words, x, y);
  };
  const disc = (x: number, y: number, r: number, fill: string) => {
    to.fillStyle = fill;
    to.beginPath();
    to.arc(x, y, r, 0, 2 * Math.PI);
    to.fill();
  };
  const ring = (x: number, y: number, r: number, width: number, ink: string) => {
    to.strokeStyle = ink;
    to.lineWidth = width;
    to.beginPath();
    to.arc(x, y, r, 0, 2 * Math.PI);
    to.stroke();
  };

  const taken: [number, number, number, number][] = [];
  const written: [string, number, number][] = [];
  const names: (() => void)[] = [];
  /** A name beside a mark, on the first side of it where none is written yet; `must` even so. */
  const name = (words: string, [x, y]: [number, number], off: number, px: number, fill: string, must = false) => {
    // Once is enough for a town that is a market, a kept place and where a voyage goes.
    const key = words.toLowerCase();
    if (written.some(([same, a, b]) => same === key && Math.hypot(a - x, b - y) < 120)) return;
    to.font = `800 ${px}px ${FONT}`;
    const [w, h] = [to.measureText(words).width, px + 3];
    const sides = [[x + off, y], [x - off - w, y], [x - w / 2, y - off - h / 2], [x - w / 2, y + off + h / 2]];
    const free = sides.find(([l, m]) => taken.every(([a, b, c, d]) => l > c || l + w < a || m - h / 2 > d || m + h / 2 < b));
    const at = free ?? (must ? sides[0] : null);
    if (!at) return;
    taken.push([at[0] - 2, at[1] - h / 2, at[0] + w + 2, at[1] + h / 2]);
    written.push([key, x, y]);
    names.push(() => text(words, at[0], at[1], px, fill));
  };

  if (o.square) {
    const { e, n, half } = o.square;
    const [[x0, y0], [x1, y1]] = [on(e - half, n + half), on(e + half, n - half)];
    to.strokeStyle = "rgb(255 255 255 / 0.75)";
    to.lineWidth = 1.5;
    to.setLineDash([8, 6]);
    to.strokeRect(x0, y0, x1 - x0, y1 - y0);
    to.setLineDash([]);
  }
  if (o.world && camera.scale <= REGIONS) {
    const { side, size: tiles } = o.world;
    for (const { id, name: called } of o.world.regions) {
      const at = on((((id - 1) % side) + 0.5) * tiles, (Math.floor((id - 1) / side) + 0.5) * tiles);
      if (!inView(at)) continue;
      text(`${called} · ${id}`, ...at, 15, "#ffffff", "center");
      const half = to.measureText(`${called} · ${id}`).width / 2;
      taken.push([at[0] - half, at[1] - 9, at[0] + half, at[1] + 9]);
    }
  }

  const dot = MARK * o.marks;
  const rim = Math.min(o.marks, 1);
  const beside = dot / 2 + 5;
  const wide = FIGURE.size * Math.max(o.marks, 0.75);
  for (const { name: called, status, figure } of o.people) {
    const at = status.at && on(...status.at);
    if (called && at && inView(at)) name(called, at, figure && !status.away ? wide / 2 + 3 : beside, 13, status.away ? PALER : PALE, true);
  }

  const harbour = (end: End) => {
    const [x, y] = on(end.e, end.n);
    if (!inView([x, y])) return;
    boat ??= BOAT.paths.map((d) => new Path2D(d));
    const r = 12;
    disc(x, y, r + 1.5, "#ffffff");
    disc(x, y, r, BOAT.fill);
    to.save();
    to.translate(x, y);
    to.scale(r / 17, r / 17);
    to.translate(-12, -12);
    to.lineCap = to.lineJoin = "round";
    to.lineWidth = 2.5;
    to.strokeStyle = "#ffffff";
    for (const path of boat) to.stroke(path);
    to.restore();
    name(end.name, [x, y], 18, 13, "#ffffff", true);
  };

  if (o.winds) arrows(to, o.winds, on, (at) => inView(at));
  if (o.voyage) {
    const { to: end, way, at } = o.voyage;
    if (way && way !== "none" && !way.there) {
      const ahead: Turn[] = way.turns.slice(way.next);
      const putsOff = way.walk[0] > 0 || !at;
      const line = [putsOff ? on(way.turns[0].e, way.turns[0].n) : on(...at!), ...(putsOff ? way.turns.slice(1) : ahead).map((t) => on(t.e, t.n))];
      if (at && way.walk[0] > 0) dotted(to, on(...at), line[0]);
      if (way.walk[1] > 0) dotted(to, line.at(-1)!, on(end.e, end.n));
      course(to, line);
      if (o.voyage.marked)
        line.slice(1, -1).forEach(([x, y], i) => {
          disc(x, y, i ? 4.5 : 6, INK);
          disc(x, y, i ? 3 : 4.5, i ? "#ffffff" : BOAT.fill);
        });
    }
    harbour(end);
  }
  if (o.bound && !(o.voyage && same(o.bound, o.voyage.to))) harbour(o.bound);
  for (const s of o.stars) {
    const at = on(s.e, s.n);
    if (!inView(at) || (o.bound && same(o.bound, s))) continue;
    star ??= new Path2D(STAR.path);
    const scale = (STAR.size * Math.max(o.marks, 0.75)) / 24;
    to.save();
    to.translate(...at);
    to.scale(scale, scale);
    to.translate(-12, -12.5);
    to.lineJoin = "round";
    to.strokeStyle = to.fillStyle = INK;
    to.lineWidth = 5;
    to.stroke(star);
    to.fill(star);
    to.strokeStyle = to.fillStyle = STAR.fill;
    to.lineWidth = 2;
    if (s.kept) to.fill(star);
    else to.stroke(star);
    to.restore();
    name(nameOf(s), at, (STAR.size * Math.max(o.marks, 0.75)) / 2 + 4, 13, "#ffffff", camera.scale >= REGIONS);
  }
  if (camera.scale >= MARKETS) {
    for (const m of o.markets) {
      const at = on(m.e, m.n);
      if (inView(at)) name(m.name, at, 14 * o.marks, camera.scale < REGIONS ? 11.5 : 13, "#ffffff");
    }
  }
  for (const write of names) write();

  /** Hollow for one gone in somewhere. */
  const draw = ([body, ...lines]: Figure, x: number, y: number, colour: string, hollow: boolean) => {
    const k = wide / 24;
    to.save();
    to.translate(x, y);
    to.scale(k, k);
    to.translate(-12, -12);
    to.lineJoin = to.lineCap = "round";
    to.strokeStyle = INK;
    to.lineWidth = (hollow ? 4.5 : 2.5) / k;
    to.stroke(pathOf(body));
    to.fillStyle = hollow ? INK : colour;
    to.fill(pathOf(body));
    if (hollow) {
      to.strokeStyle = colour;
      to.lineWidth = 2 / k;
      to.stroke(pathOf(body));
    }
    to.strokeStyle = FIGURE.line;
    to.lineWidth = FIGURE.width;
    for (const line of lines) to.stroke(pathOf(line));
    to.restore();
  };

  for (const { status, colour, toward, figure } of [...o.people].reverse()) {
    if (!status.at) continue;
    const [x, y] = on(...status.at);
    if (!inView([x, y])) continue;
    if (toward && !status.away) {
      const [tx, ty] = on(...toward);
      const edge = (figure ? wide : dot) / 2;
      if (Math.hypot(tx - x, ty - y) > edge) arrow(to, x, y, Math.atan2(ty - y, tx - x), edge, rim);
    }
    if (figure && !status.away) draw(figure, x, y, colour, status.inside);
    else if (status.inside || status.away) {
      ring(x, y, dot * 0.5, 2.5 * o.marks, INK);
      ring(x, y, dot * 0.5, 1.5 * o.marks, status.away ? AWAY : colour);
    } else {
      disc(x, y, dot / 2, INK);
      disc(x, y, dot / 2 - rim, colour);
    }
  }
  if (o.pin) {
    const [x, y] = on(o.pin.e, o.pin.n);
    ring(x, y, 10, 4, INK);
    ring(x, y, 10, 2.5, PIN);
    if (o.pin.empty) disc(x, y, 2.5, PIN);
  }
}

const long = ([ax, ay]: [number, number], [bx, by]: [number, number]) => Math.hypot(bx - ax, by - ay);

/** The part on foot. */
function dotted(to: CanvasRenderingContext2D, a: [number, number], b: [number, number]) {
  to.lineCap = "round";
  for (const [width, ink] of [[7, INK], [4, "#ffffff"]] as const) {
    to.strokeStyle = ink;
    to.lineWidth = width;
    to.setLineDash([0.1, 10]);
    to.beginPath();
    to.moveTo(...a);
    to.lineTo(...b);
    to.stroke();
  }
  to.setLineDash([]);
}

/** The way by sea, with which way it goes. */
function course(to: CanvasRenderingContext2D, line: [number, number][]) {
  to.lineCap = to.lineJoin = "round";
  for (const [width, ink] of [[9, "rgb(16 20 24 / 0.8)"], [5.5, "#ffffff"]] as const) {
    to.strokeStyle = ink;
    to.lineWidth = width;
    to.beginPath();
    line.forEach((p, i) => (i ? to.lineTo(...p) : to.moveTo(...p)));
    to.stroke();
  }
  to.strokeStyle = BOAT.fill;
  to.lineWidth = 1.8;
  let since = 24;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const far = long(a, b);
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    // A line that runs far off the screen has its marks only as far as one could look.
    for (let at = 34 - since; at < far && at < 6000; at += 34) {
      if (at < 0) continue;
      const [x, y] = [a[0] + Math.cos(angle) * at, a[1] + Math.sin(angle) * at];
      to.beginPath();
      for (const side of [-1, 1]) {
        to.moveTo(x + Math.cos(angle) * 2, y + Math.sin(angle) * 2);
        to.lineTo(x + Math.cos(angle + side * 2.4) * 2.6, y + Math.sin(angle + side * 2.4) * 2.6);
      }
      to.stroke();
    }
    since = (since + far) % 34;
  }
}

function arrows(to: CanvasRenderingContext2D, w: Winds, on: (e: number, n: number) => [number, number], seen: (at: [number, number]) => boolean) {
  to.lineCap = to.lineJoin = "round";
  to.beginPath();
  for (let i = 0; i < w.degrees.length; i++) {
    const degrees = w.degrees[i];
    if (Number.isNaN(degrees)) continue;
    const at = on(w.from[0] + (i % w.across) * w.step[0], w.from[1] + Math.floor(i / w.across) * w.step[1]);
    if (!seen(at)) continue;
    const a = (-degrees * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (along: number, aside: number): [number, number] => [at[0] + c * along - s * aside, at[1] + s * along + c * aside];
    to.moveTo(...p(-9, 0));
    to.lineTo(...p(9, 0));
    to.moveTo(...p(4, -4));
    to.lineTo(...p(9, 0));
    to.lineTo(...p(4, 4));
  }
  to.strokeStyle = "rgb(16 20 24 / 0.35)";
  to.lineWidth = 3.6;
  to.stroke();
  to.strokeStyle = "rgb(255 255 255 / 0.75)";
  to.lineWidth = 1.7;
  to.stroke();
}

/** Which way someone is walking. */
function arrow(to: CanvasRenderingContext2D, x: number, y: number, angle: number, r: number, rim: number) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const at = (along: number, aside: number): [number, number] => [x + (c * along - s * aside) * r, y + (s * along + c * aside) * r];
  to.beginPath();
  to.moveTo(...at(2.4, 0));
  to.lineTo(...at(1.2, 0.75));
  to.lineTo(...at(1.2, -0.75));
  to.closePath();
  to.fillStyle = "#ffffff";
  to.fill();
  to.strokeStyle = INK;
  to.lineWidth = rim;
  to.stroke();
}
