import { describe, expect, it } from "vitest";
import { addGrocery, listGroceries, listMeals, setGroceryDone, setMeal } from "./kitchen";

describe("groceries", () => {
  it("brings a checked item back instead of listing it twice, and drops checked items after a day", () => {
    addGrocery("Milk", "", 1_000);
    const milk = listGroceries(1_000).find((item) => item.name === "Milk")!;
    setGroceryDone(milk.id, true, 2_000);
    addGrocery("milk", "", 3_000);
    expect(listGroceries(3_000).filter((item) => item.name.toLowerCase() === "milk")).toEqual([{ id: milk.id, name: "Milk", store: "", done: false }]);

    setGroceryDone(milk.id, true, 4_000);
    expect(listGroceries(4_000 + 23 * 3_600_000).some((item) => item.id === milk.id)).toBe(true);
    expect(listGroceries(4_000 + 25 * 3_600_000).some((item) => item.id === milk.id)).toBe(false);
  });

  it("keeps the same item on different stores' lists apart", () => {
    addGrocery("Eggs", "Costco", 5_000);
    addGrocery("eggs", "HEB", 5_000);
    addGrocery("EGGS", "Costco", 6_000);
    const eggs = listGroceries(6_000).filter((item) => item.name.toLowerCase() === "eggs");
    expect(eggs.map((item) => item.store).sort()).toEqual(["Costco", "HEB"]);
  });
});

describe("meals", () => {
  it("lists a week with blanks, clears a meal set to empty, and keeps lunch and dinner apart", () => {
    setMeal("dinner", "2026-12-22", "Tacos");
    setMeal("dinner", "2026-12-23", "Soup");
    setMeal("dinner", "2026-12-23", "");
    setMeal("lunch", "2026-12-22", "Sandwiches");
    expect(listMeals("lunch", "2026-12-22", 1)).toEqual([{ date: "2026-12-22", meal: "Sandwiches" }]);
    expect(listMeals("dinner", "2026-12-21", 3)).toEqual([
      { date: "2026-12-21", meal: "" },
      { date: "2026-12-22", meal: "Tacos" },
      { date: "2026-12-23", meal: "" },
    ]);
  });
});
