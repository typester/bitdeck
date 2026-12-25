import { describe, expect, it } from "vitest";
import { MAX_SUGGESTIONS, NameStarts, narrow, prefixRange, startOf, type FoundPlayer } from "#data/names.ts";

const player = (name: string, i = 0): FoundPlayer => ({ entityId: String(i + 1), identity: `0x${i + 10}`, name });
/** Made up, in no order, as the relays give them. */
const KAP = ["Kaplan", "Kapsa", "Kaplowie", "Kapatha", "kapital", "Kapyong", "KapsLock"].map(player);
const names = (text: string, without: string[] = [], of = KAP) => narrow(of, text, without).map((p) => p.name);

describe("the range of names a start covers", () => {
  it("runs from the start to the next string of its length", () => {
    expect(prefixRange("ka")).toEqual({ lo: "ka", hi: "kb" });
    expect(prefixRange("KA")).toEqual({ lo: "ka", hi: "kb" });
    expect(prefixRange("zz")).toEqual({ lo: "zz", hi: "z{" });
    expect(prefixRange("t9")).toEqual({ lo: "t9", hi: "t:" });
    expect(prefixRange("øy")).toEqual({ lo: "øy", hi: "øz" });
    expect(prefixRange("αβ")).toEqual({ lo: "αβ", hi: "αγ" });
  });

  it("takes only what a name can hold, so nothing else reaches the query", () => {
    expect(prefixRange("")).toBeNull();
    expect(prefixRange("a b")).toBeNull();
    expect(prefixRange("a'")).toBeNull();
    expect(prefixRange("a;")).toBeNull();
  });

  it("starts at two characters", () => {
    expect(startOf("k")).toBeNull();
    expect(startOf("Ka")).toBe("ka");
    expect(startOf(" kaplan ")).toBe("ka");
    expect(startOf("k'")).toBeNull();
    expect(startOf("")).toBeNull();
  });
});

describe("narrowing a start's names", () => {
  it("keeps the names starting with the text, case aside, in alphabetical order", () => {
    expect(names("kapl")).toEqual(["Kaplan", "Kaplowie"]);
    expect(names("KAPS")).toEqual(["Kapsa", "KapsLock"]);
    expect(names("ka")).toEqual(["Kapatha", "kapital", "Kaplan", "Kaplowie", "Kapsa", "KapsLock", "Kapyong"]);
    expect(names("kapz")).toEqual([]);
  });

  it("leaves out who is on the board already, and stops at eight", () => {
    expect(names("kapl", ["kaplan"])).toEqual(["Kaplowie"]);
    const many = Array.from({ length: 20 }, (_, i) => player(`Ka${String(i).padStart(2, "0")}`, i));
    expect(names("ka", [], many)).toHaveLength(MAX_SUGGESTIONS);
    expect(names("ka", ["ka00"], many)[0]).toBe("Ka01");
  });
});

describe("reading each start once", () => {
  it("asks the relays once for a start, however often it is wanted", async () => {
    const asked: string[] = [];
    const starts = new NameStarts(async (lo, hi) => {
      asked.push(`${lo}-${hi}`);
      return KAP;
    });
    const both = Promise.all([starts.load("ka"), starts.load("ka")]);
    expect(await starts.coming("ka")).toBe(KAP);
    const [a, b] = await both;
    expect(a).toBe(KAP);
    expect(b).toBe(KAP);
    expect(await starts.load("ka")).toBe(KAP);
    expect(starts.known("ka")).toBe(KAP);
    expect(starts.coming("ka")).toBeUndefined();
    expect(asked).toEqual(["ka-kb"]);
  });

  it("asks again after a failed read", async () => {
    let calls = 0;
    const quill = [player("Quill")];
    const starts = new NameStarts(async () => {
      calls += 1;
      if (calls === 1) throw new Error("429");
      return quill;
    });
    await expect(starts.load("qu")).rejects.toThrow("429");
    expect(starts.known("qu")).toBeUndefined();
    expect(await starts.load("qu")).toBe(quill);
    expect(calls).toBe(2);
  });
});
