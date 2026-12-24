// What a waystone teleport costs, in the steps of the server's own sums, single precision and all.

const f = Math.fround;
const RATIO = f(0.8660254);
const [OUTER_LARGE, OUTER_SMALL] = [10, f(10 / 3)];
const [INNER_LARGE, INNER_SMALL] = [f(OUTER_LARGE * RATIO), f(OUTER_SMALL * RATIO)];
const MILLI = 1000;

type Pair = [number, number];

function floatWorld(x: number, z: number): Pair {
  const [ix, iz] = [f(f(x) / MILLI), f(f(z) / MILLI)];
  return [f(f(f(2 * ix) * INNER_SMALL) + f(iz * INNER_SMALL)), f(f(1.5 * iz) * OUTER_SMALL)];
}

const smallCentre = (x: number, z: number): Pair => [f(f(f(2 * x) * INNER_SMALL) + f(z * INNER_SMALL)), f(f(1.5 * z) * OUTER_SMALL)];

function floatAt(wx: number, wz: number): Pair {
  const offset = f(wz / f(OUTER_SMALL * 3));
  let x = f(wx / f(INNER_SMALL * 2));
  let y = f(-x);
  x = f(x - offset);
  y = f(y - offset);
  const z = f(f(-x) - y);
  return [Math.trunc(f(f(x + f(0.5 / MILLI)) * MILLI)), Math.trunc(f(f(z + f(0.5 / MILLI)) * MILLI))];
}

/** Halves away from zero. */
const round = (v: number) => (Math.abs(v - Math.trunc(v)) >= 0.5 ? Math.trunc(v) + Math.sign(v) : Math.trunc(v));

function largeAt(wx: number, wz: number): Pair {
  const offset = f(wz / f(OUTER_LARGE * 3));
  let x = f(wx / f(INNER_LARGE * 2));
  let y = f(-x);
  x = f(x - offset);
  y = f(y - offset);
  let ix = round(x);
  const iy = round(y);
  let iz = round(f(f(-x) - y));
  if (ix + iy + iz !== 0) {
    const [dx, dy, dz] = [Math.abs(f(x - ix)), Math.abs(f(y - iy)), Math.abs(f(f(f(-x) - y) - iz))];
    if (dx > dy && dx > dz) ix = -iy - iz;
    else if (dz > dy) iz = -ix - iy;
  }
  return [ix, iz];
}

/** From a place in tiles to a stone's. Into another region the bag's fill multiplies it: this is the empty bag's. */
export function energy(from: Pair, stone: { e: number; n: number }): number {
  const [x, z] = [Math.round(from[0] * 3000), Math.round(from[1] * 3000)];
  const a = largeAt(...floatWorld(x - Math.trunc(z / 2), z));
  const sz = Math.round(stone.n * 3);
  // A teleport lands on the small hex east of the stone.
  const b = largeAt(...floatWorld(...floatAt(...smallCentre(Math.round(stone.e * 3 - sz / 2) + 1, sz))));
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  return Math.ceil(f(f((Math.abs(dx) + Math.abs(dx + dz) + Math.abs(dz)) / 2) * f(0.0025)));
}
