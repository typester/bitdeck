// The view: its middle in tiles, and how many CSS pixels a tile is wide.

import { ROW } from "./hex.ts";

export interface Camera {
  e: number;
  n: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A tile no wider than this. */
export const MOST = 128;

export const toScreen = (c: Camera, size: Size, e: number, n: number): [number, number] => [
  (e - c.e) * c.scale + size.width / 2,
  (c.n - n) * c.scale * ROW + size.height / 2,
];

export const toTiles = (c: Camera, size: Size, x: number, y: number): [number, number] => [
  c.e + (x - size.width / 2) / c.scale,
  c.n - (y - size.height / 2) / (c.scale * ROW),
];

/** As far out as there is something to see: three regions and a little across the shorter side. */
export const leastScale = (size: Size, region: number): number => Math.min(size.width, size.height / ROW) / (region * 3.3);

/** Zoomed by a factor, the place at this point of the screen staying under it. */
export function zoomed(c: Camera, size: Size, x: number, y: number, by: number, least: number): Camera {
  const scale = Math.min(Math.max(c.scale * by, Math.min(least, c.scale)), MOST);
  const [e, n] = toTiles(c, size, x, y);
  return { e: e - (x - size.width / 2) / scale, n: n + (y - size.height / 2) / (scale * ROW), scale };
}

/** The regions the view touches. Region n is at column (n - 1) % side, row (n - 1) / side, from the south-west. */
export function regionsIn(c: Camera, size: Size, regions: number[], side: number, tiles: number): number[] {
  const [w, h] = [size.width / 2 / c.scale, size.height / 2 / (c.scale * ROW)];
  return regions.filter((id) => {
    const [e, n] = [((id - 1) % side) * tiles, Math.floor((id - 1) / side) * tiles];
    return c.e + w > e && c.e - w < e + tiles && c.n + h > n && c.n - h < n + tiles;
  });
}

export const regionAt = (e: number, n: number, side: number, tiles: number): number => Math.floor(n / tiles) * side + Math.floor(e / tiles) + 1;
