import { describe, expect, it } from "vitest";
import { placeOf } from "#lib/useMoving.ts";

const LINE = 39;
const room = (width: number) => ({ width, gap: 5, line: LINE });

describe("placeOf", () => {
  it("goes in front of another once it is nearer to that place than to its own", () => {
    const at = (x: number) => placeOf(109, [88, 160], room(1000), x, 0);
    expect([0, 46, 47, 93, 175, 176, 400].map(at)).toEqual([0, 0, 1, 1, 1, 2, 2]);
  });

  it("puts a wide one before a narrow one at the front, and at the very end", () => {
    expect(placeOf(160, [70, 78, 69], room(1000), 0, 0)).toBe(0);
    expect(placeOf(160, [70, 78, 69], room(1000), -40, 0)).toBe(0);
    expect(placeOf(160, [70, 78, 69], room(240), 80, LINE)).toBe(3);
  });

  it("takes the line it is held at, or the nearest there is", () => {
    const at = (x: number, y: number) => placeOf(90, [90, 90, 90], room(200), x, y);
    expect([at(100, 19), at(100, 20), at(0, LINE), at(95, LINE)]).toEqual([1, 3, 2, 3]);
    expect([at(0, -100), at(0, 500), at(100, 500)]).toEqual([0, 2, 3]);
  });

  it("takes both places where it does not fit at a line's end: before what is there, or after it on the next line", () => {
    const at = (x: number, y: number) => placeOf(120, [90, 60, 90], room(200), x, y);
    expect([at(95, 0), at(160, 0), at(0, LINE), at(95, LINE), at(0, 2 * LINE)]).toEqual([1, 2, 2, 3, 3]);
  });

  it("can put every one of them in every place, however wide the row is", () => {
    const all = [88, 109, 160, 70, 105, 88, 78, 80, 69, 77, 69];
    for (let width = 260; width <= 1100; width += 40) {
      all.forEach((held, own) => {
        const others = all.filter((_, i) => i !== own);
        const got = new Set<number>();
        for (let y = 0; y < 8 * LINE; y += LINE) for (let x = 0; x < width; x += 5) got.add(placeOf(held, others, room(width), x, y));
        expect([...got].sort((a, b) => a - b), `${held} in ${width}`).toEqual(all.map((_, i) => i));
      });
    }
  });
});
