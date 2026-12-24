import { describe, expect, it } from "vitest";
import { CHUNK, landColour, PAVED, paving, pavingColour, SIZE, terrain, waterColour } from "../../scripts/ground.ts";

const cells = <T>(of: (cell: number) => T) => Array.from({ length: CHUNK * CHUNK }, (_, cell) => of(cell));

describe("the ground's colours", () => {
  it("are a tile's biomes by their weights", () => {
    expect(landColour(1, 128)).toBe(0x5e8c3f);
    expect(landColour(1 | (5 << 8), 64 | (64 << 8))).toBe(0x8e833b);
    expect(landColour(99, 128)).toBe(0x8a8a8a);
    expect(landColour(4, 0)).toBe(0xa9c265);
  });

  it("darken with the water's depth, each kind of water in its own", () => {
    expect([waterColour(3, 0), waterColour(3, 20), waterColour(4, 99)]).toEqual([0x5e9bcb, 0x1c4a78, 0x1c4a78]);
    expect([waterColour(1, 10), waterColour(5, 6)]).toEqual([0x2d6a9e, 0x4a6a62]);
  });

  it("are a paving's material, toward the colour in its name", () => {
    expect([pavingColour("Rough Gravel Path"), pavingColour("Something new")]).toEqual([0xb3a994, 0xa5a29c]);
    expect(pavingColour("Brick Floor (Blue)")).not.toBe(pavingColour("Brick Floor"));
  });
});

describe("a region's terrain", () => {
  it("is a byte a tile from the south-west, by a palette whose first is no ground at all", () => {
    const chunk = [0, 241, 162, 1, cells(() => 1), cells(() => 128), cells(() => 10), cells((c) => (c === 33 ? 15 : 0)), "0x" + "00".repeat(33) + "02" + "00".repeat(990)];
    const { bytes, palette } = terrain([chunk], 240, 160);
    expect(bytes).toHaveLength(SIZE * SIZE);
    expect(palette).toEqual([0x1b3550, 0x5e8c3f, waterColour(2, 5)]);
    const at = (e: number, n: number) => bytes[n * SIZE + e];
    expect([at(0, 0), at(32, 64), at(33, 65), at(63, 95), at(64, 64)]).toEqual([0, 1, 2, 1, 0]);
  });
});

describe("a region's paving", () => {
  it("has the paved chunks alone, each with its place", () => {
    const small = (e: number, n: number): [number, number] => [(240 * CHUNK + e) * 3, (160 * CHUNK + n) * 3];
    const place = (id: string, [x, z]: [number, number]) => [id, "0", x, z, 1];
    const places = [place("a", small(0, 0)), place("b", small(40, 70)), place("c", small(41, 70)), place("lost", small(1, 1)), place("far", [0, 0])];
    const kinds = [["a", 1], ["b", 2], ["c", 1], ["far", 1]];
    const { bytes, palette, chunks } = paving(places, kinds, new Map([[1, "Gravel"], [2, "Brick"]]), 240, 160);
    expect([chunks, palette]).toEqual([2, [0xb3a994, 0xa0522d]]);
    // Copied, as the bytes of a chunk may begin anywhere.
    expect([...new Uint16Array(new Uint8Array(bytes.subarray(0, 4)).buffer)]).toEqual([0, 2 * 80 + 1]);
    const at = (slot: number, x: number, z: number) => bytes[4 + slot * PAVED * PAVED + z * PAVED + x];
    expect([at(0, 0, 0), at(0, 3, 3), at(1, 24, 18), at(1, 27, 18)]).toEqual([1, 0, 2, 1]);
  });
});
