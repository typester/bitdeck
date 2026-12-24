// The marks' shapes and sizes: every mark fits in the circle of a player's dot.

export type Shape = "circle" | "square" | "triangle" | "diamond";
export const SHAPES: Shape[] = ["circle", "square", "triangle", "diamond"];

/** Across a mark, a place's badge, and how wide their dark edge is, in CSS pixels at the usual size. */
export const [MARK, BADGE, RIM] = [8, 16, 1];
export const INK = "#101418";
/** A resource inside a cave: its mark on a dark hole twice as wide, in the caves' brown. */
export const HOLE = { fill: "#18110e", ink: "#6d4c41" };
export const AWAY = "#9e9e9e";
/** A place the visitor keeps: Lucide's star, ISC, in a square of 24. */
export const STAR = {
  path: "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z",
  fill: "#ffd34d",
  /** Of one filled on a card, light or dark. */
  edge: "#b98900",
  size: 20,
};
