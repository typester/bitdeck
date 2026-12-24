// A pastel colour for each skill: the dot beside a station, a task's icon tile and its progress bar.

const COLORS: Record<string, string> = {
  Tailoring: "#b48cff",
  Smithing: "#ff9a62",
  Farming: "#86cc5e",
  Mining: "#93a3b8",
  Carpentry: "#dca064",
  Leatherworking: "#cf8660",
  Cooking: "#ffc23d",
  Forestry: "#52c084",
  Foraging: "#5fd0b6",
  Fishing: "#55aef7",
  Masonry: "#bfae99",
  Taming: "#ff8cb4",
  Scholar: "#72bdf5",
  Hunting: "#ff7563",
  Construction: "#b0a8a0",
  Sailing: "#4fc3d9",
  Slayer: "#e5737f",
  Merchanting: "#e8c26a",
};

export function skillColor(skill: string): string {
  return COLORS[skill] ?? "#a9a3b6";
}
