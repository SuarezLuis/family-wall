import { describe, expect, it } from "vitest";
import { summarize } from "./summary";

describe("summarize", () => {
  it("writes events in local time with the calendar's name, dinners and grocery ids", () => {
    const text = summarize({
      today: "2026-12-21",
      timezone: "America/Chicago",
      clock: "12",
      unit: "F",
      days: [
        {
          date: "2026-12-21",
          events: [
            { calendar: "fam", title: "Trip", location: "", allDay: true, start: "2026-12-21", end: "2026-12-22" },
            { calendar: "fam", title: "Soccer", location: "Field 3", who: "Catalina", notes: "Shin guards", allDay: false, start: Date.parse("2026-12-21T23:00:00Z"), end: Date.parse("2026-12-22T00:00:00Z") },
          ],
        },
      ],
      countdowns: [],
      calendars: [{ id: "fam", name: "Family", color: "#000000", error: null, fetchedAt: 1 }],
      weather: null,
      lunches: [],
      dinners: [{ date: "2026-12-21", meal: "Tacos" }],
      people: [{ name: "Catalina", color: "#ec4899" }],
      stores: ["Costco"],
      groceries: [
        { id: 7, name: "Milk", store: "", done: false },
        { id: 8, name: "Eggs", store: "Costco", done: false },
      ],
    });
    expect(text).toContain("- all day: Trip [Family]");
    expect(text).toContain('Family members (for "who"): Catalina.');
    expect(text).toContain("- 5:00 PM–6:00 PM: Soccer (for Catalina) [Family] at Field 3; notes: Shin guards");
    expect(text).toContain("- lunch: not set\n- dinner: Tacos");
    expect(text).toContain("- 7: Milk\n");
    expect(text).toContain("- 8: Eggs, Costco");
  });
});
