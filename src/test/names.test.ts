import { describe, expect, it } from "vitest";
import { MAX_SUGGESTIONS, NameStarts, narrow, prefixRange, startOf } from "#data/names.ts";

/** Made up, in no order, as the relays give them. */
const KAP = ["Kaplan", "Kapsa", "Kaplowie", "Kapatha", "kapital", "Kapyong", "KapsLock"];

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
    expect(narrow(KAP, "kapl", [])).toEqual(["Kaplan", "Kaplowie"]);
    expect(narrow(KAP, "KAPS", [])).toEqual(["Kapsa", "KapsLock"]);
    expect(narrow(KAP, "ka", [])).toEqual(["Kapatha", "kapital", "Kaplan", "Kaplowie", "Kapsa", "KapsLock", "Kapyong"]);
    expect(narrow(KAP, "kapz", [])).toEqual([]);
  });

  it("leaves out who is on the board already, and stops at eight", () => {
    expect(narrow(KAP, "kapl", ["kaplan"])).toEqual(["Kaplowie"]);
    const many = Array.from({ length: 20 }, (_, i) => `Ka${String(i).padStart(2, "0")}`);
    expect(narrow(many, "ka", [])).toHaveLength(MAX_SUGGESTIONS);
    expect(narrow(many, "ka", ["ka00"])[0]).toBe("Ka01");
  });
});

describe("reading each start once", () => {
  it("asks the relays once for a start, however often it is wanted", async () => {
    const asked: string[] = [];
    const names = new NameStarts(async (lo, hi) => {
      asked.push(`${lo}-${hi}`);
      return KAP;
    });
    const [a, b] = await Promise.all([names.load("ka"), names.load("ka")]);
    expect(a).toBe(KAP);
    expect(b).toBe(KAP);
    expect(await names.load("ka")).toBe(KAP);
    expect(names.known("ka")).toBe(KAP);
    expect(asked).toEqual(["ka-kb"]);
  });

  it("asks again after a failed read", async () => {
    let calls = 0;
    const names = new NameStarts(async () => {
      calls += 1;
      if (calls === 1) throw new Error("429");
      return ["Quill"];
    });
    await expect(names.load("qu")).rejects.toThrow("429");
    expect(names.known("qu")).toBeUndefined();
    expect(await names.load("qu")).toEqual(["Quill"]);
    expect(calls).toBe(2);
  });
});
