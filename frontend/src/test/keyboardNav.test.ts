import { describe, expect, it } from "vitest";
import { nextCardIndex } from "@/features/bookings/utils/keyboard";

describe("nextCardIndex", () => {
  it("starts at the first card for J and the last for K when nothing is focused", () => {
    expect(nextCardIndex(-1, 5, 1)).toBe(0);
    expect(nextCardIndex(-1, 5, -1)).toBe(4);
  });

  it("moves one card in the requested direction", () => {
    expect(nextCardIndex(1, 5, 1)).toBe(2);
    expect(nextCardIndex(1, 5, -1)).toBe(0);
  });

  it("clamps at both ends instead of wrapping", () => {
    expect(nextCardIndex(4, 5, 1)).toBe(4);
    expect(nextCardIndex(0, 5, -1)).toBe(0);
  });

  it("returns -1 for an empty list", () => {
    expect(nextCardIndex(-1, 0, 1)).toBe(-1);
  });
});
