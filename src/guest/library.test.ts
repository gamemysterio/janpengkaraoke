import { describe, expect, it } from "vitest";
import { GUEST_CATEGORIES, pickRandomQuery, shuffleItems } from "./library";

describe("guest library categories and randomization", () => {
  it("places played history as the very first category", () => {
    expect(GUEST_CATEGORIES[0]?.id).toBe("history");
    expect(GUEST_CATEGORIES.slice(1).every((category) => category.queries.length >= 6)).toBe(true);
  });

  it("picks a different query from the previous one when available", () => {
    const queries = ["q1", "q2", "q3"];
    for (const previous of queries) {
      for (const roll of [0, 0.25, 0.5, 0.75, 0.99]) {
        const picked = pickRandomQuery(queries, previous, () => roll);
        expect(queries).toContain(picked);
        expect(picked).not.toBe(previous);
      }
    }
    expect(pickRandomQuery(["only"], "only")).toBe("only");
    expect(pickRandomQuery([])).toBe("");
  });

  it("shuffles items without mutating the source array", () => {
    const original = ["a", "b", "c", "d", "e"];
    let step = 0;
    const rolls = [0.1, 0.8, 0.3, 0.6];
    const shuffled = shuffleItems(original, () => rolls[step++ % rolls.length]);

    expect(original).toEqual(["a", "b", "c", "d", "e"]);
    expect(shuffled).toHaveLength(original.length);
    expect([...shuffled].sort()).toEqual([...original].sort());
  });
});
