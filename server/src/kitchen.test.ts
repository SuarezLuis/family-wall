import { describe, expect, it } from "vitest";
import { addGrocery, listDinners, listGroceries, setDinner, setGroceryDone } from "./kitchen";

describe("groceries", () => {
  it("brings a checked item back instead of listing it twice, and drops checked items after a day", () => {
    addGrocery("Milk", 1_000);
    const milk = listGroceries(1_000).find((item) => item.name === "Milk")!;
    setGroceryDone(milk.id, true, 2_000);
    addGrocery("milk", 3_000);
    expect(listGroceries(3_000).filter((item) => item.name.toLowerCase() === "milk")).toEqual([{ id: milk.id, name: "Milk", done: false }]);

    setGroceryDone(milk.id, true, 4_000);
    expect(listGroceries(4_000 + 23 * 3_600_000).some((item) => item.id === milk.id)).toBe(true);
    expect(listGroceries(4_000 + 25 * 3_600_000).some((item) => item.id === milk.id)).toBe(false);
  });
});

describe("dinners", () => {
  it("lists a week with blanks and clears a dinner set to empty", () => {
    setDinner("2026-12-22", "Tacos");
    setDinner("2026-12-23", "Soup");
    setDinner("2026-12-23", "");
    expect(listDinners("2026-12-21", 3)).toEqual([
      { date: "2026-12-21", meal: "" },
      { date: "2026-12-22", meal: "Tacos" },
      { date: "2026-12-23", meal: "" },
    ]);
  });
});
