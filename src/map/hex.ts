// The game's tiles: pointy-top hexagons a tile wide, their rows √3/2 of a tile apart, the odd ones half a tile east. E and
// N are the game's coordinates in tiles, three small hexes each way.

export const ROW = Math.sqrt(3) / 2;

/** Tiles across a hexagon drawn at this many pixels a tile: one close in, else a power of two that keeps it 8 px across. */
export function lodFor(scale: number): number {
  if (scale >= 3) return 1;
  let tiles = 2;
  while (tiles * scale < 8) tiles *= 2;
  return tiles;
}

/** How dark the lines between tiles are: they come in as the tiles grow. Between far hexagons they are always faint. */
export const gridAlpha = (scale: number): number => (scale < 3 ? 0.25 : Math.min(Math.max((scale - 9) / 14, 0), 1) * 0.5);

export const distance = (e0: number, n0: number, e1: number, n1: number): number => Math.hypot(e1 - e0, (n1 - n0) * ROW);

const HEADINGS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** "167 tiles SE". */
export function whereTo(e0: number, n0: number, e1: number, n1: number): string {
  const far = distance(e0, n0, e1, n1);
  const turn = (Math.atan2(e1 - e0, (n1 - n0) * ROW) / (2 * Math.PI) + 1) * 8;
  return `${far < 10 ? far.toFixed(1) : Math.round(far).toLocaleString("en-US")} tiles ${HEADINGS[Math.round(turn) % 8]}`;
}
