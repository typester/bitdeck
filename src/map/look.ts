// The marks' shapes and sizes: every mark fits in the circle of a player's dot.

export type Shape = "circle" | "square" | "triangle" | "diamond";
export const SHAPES: Shape[] = ["circle", "square", "triangle", "diamond"];

/** Across a mark, a place's badge, and how wide their dark edge is, in CSS pixels at the usual size. */
export const [MARK, BADGE, RIM] = [8, 16, 1];
export const INK = "#101418";
/** A resource inside a cave: its mark on a dark hole twice as wide, in the caves' brown. */
export const HOLE = { fill: "#18110e", ink: "#6d4c41" };
export const AWAY = "#9e9e9e";
/** A mark of somebody's own in the dot's place, as paths in a square of 24: the first filled in their colour, the rest drawn on it. */
export type Figure = readonly string[];
export const FIGURE = { size: 20, line: "#ffffff", width: 2.8 };
/** Where a boat goes: Lucide's sailboat, ISC, in a square of 24 on a disc of this colour. */
export const BOAT = {
  paths: [
    "M10 2v15",
    "M7 22a4 4 0 0 1-4-4 1 1 0 0 1 1-1h16a1 1 0 0 1 1 1 4 4 0 0 1-4 4z",
    "M9.159 2.46a1 1 0 0 1 1.521-.193l9.977 8.98A1 1 0 0 1 20 13H4a1 1 0 0 1-.824-1.567z",
  ],
  fill: "#5865e0",
};
/** A place the visitor keeps: Lucide's star, ISC, in a square of 24. */
export const STAR = {
  path: "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z",
  fill: "#ffd34d",
  /** Of one filled on a card, light or dark. */
  edge: "#b98900",
  size: 20,
};
