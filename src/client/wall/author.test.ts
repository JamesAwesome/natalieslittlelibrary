import { describe, expect, test } from "vitest";
import { authorKey } from "./author";

describe("authorKey", () => {
  test.each([
    ["Frank Herbert", "Herbert", "Frank"],
    ["Ursula K. Le Guin", "Le Guin", "Ursula K."],
    ["Daphne du Maurier", "du Maurier", "Daphne"],
    ["Martin Luther King Jr.", "King", "Martin Luther"],
    ["Martin Luther King, Jr.", "King", "Martin Luther"],
    ["Herbert, Frank", "Herbert", "Frank"],
    ["Homer", "Homer", ""],
    ["Van Morrison", "Morrison", "Van"],
    ["  Octavia   E.  Butler ", "Butler", "Octavia E."],
    ["", "", ""],
  ])("%j", (name, surname, rest) => {
    expect(authorKey(name)).toEqual({ surname, rest });
  });
});
