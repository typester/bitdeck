// The marks' shapes and sizes: every mark fits in the circle of a player's dot.

export type Shape = "circle" | "square" | "triangle" | "diamond";
export const SHAPES: Shape[] = ["circle", "square", "triangle", "diamond"];

/** Across a mark, a place's badge, and how wide their dark edge is, in CSS pixels at the usual size. */
export const [MARK, BADGE, RIM] = [8, 16, 1];
export const INK = "#101418";
/** A resource inside a cave: its mark on a dark hole twice as wide, in the caves' brown. */
export const HOLE = { fill: "#18110e", ink: "#6d4c41" };
export const AWAY = "#9e9e9e";
