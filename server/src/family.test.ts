import { describe, expect, it } from "vitest";
import { exportAll, restoreAll } from "./backup";
import { addEvent, claimDueReminders, eventInput, expandEvent, familyIcs, getEvent, listEvents, removeEvent, resolveEvent, reviseEvent } from "./family";
import { expandFeed } from "./ical";
import { columns, inWindow, monthGrid, zonedInstant } from "./time";

const zone = "America/Chicago";
const resolve = (input: object) => resolveEvent(eventInput.parse(input), zone);

describe("family calendar", () => {
  it("reads local times in the family's zone: all-day ranges, an hour by default, overnight", () => {
    expect(resolve({ title: "Trip", date: "2027-01-08", endDate: "2027-01-10" })).toMatchObject({ allDay: true, start: "2027-01-08", end: "2027-01-11" });
    expect(resolve({ title: "Dentist", date: "2027-01-05", start: "15:00" })).toMatchObject({
      allDay: false,
      start: Date.parse("2027-01-05T21:00:00Z"),
      end: Date.parse("2027-01-05T22:00:00Z"),
    });
    expect(resolve({ title: "Party", date: "2027-01-05", start: "21:00", end: "01:00" })).toMatchObject({ end: Date.parse("2027-01-06T07:00:00Z") });
    expect(eventInput.safeParse({ title: "x", date: "2027-01-05", end: "10:00" }).success).toBe(false);
  });

  it("publishes a feed that reads back as the same events", () => {
    const now = Date.parse("2027-01-04T12:00:00Z");
    const events = [
      { ...resolve({ title: "Dentist; checkup", date: "2027-01-05", start: "15:00", location: "Smile, Inc" }), id: 1 },
      { ...resolve({ title: "Trip", date: "2027-01-08", endDate: "2027-01-10" }), id: 2 },
    ];
    const back = expandFeed(familyIcs(events, "Family", zone, now), now, now + 30 * 86_400_000, zone);
    expect(back).toEqual(events.map(({ title, location, allDay, start, end }) => ({ title, location, allDay, start, end })));
  });

  it("puts whose event it is in the title and notes in the description", () => {
    const event = { ...resolve({ title: "Doctor", date: "2027-01-05", start: "10:00", who: "Catalina", notes: "Bring the shot card" }), id: 3 };
    expect(event).toMatchObject({ who: "Catalina", notes: "Bring the shot card" });
    const ics = familyIcs([event], "Family", zone);
    expect(ics).toContain("SUMMARY:Catalina: Doctor\r\n");
    expect(ics).toContain("DESCRIPTION:Bring the shot card\r\n");
    const stored = addEvent(event);
    expect(listEvents(Date.parse("2027-01-04T12:00:00Z")).find((listed) => listed.id === stored.id)).toMatchObject({ who: "Catalina", notes: "Bring the shot card" });
  });

  it("sends a reminder once, when it's due, and not after the event is over", () => {
    const event = addEvent(resolve({ title: "Soccer", date: "2027-02-01", start: "17:00", remind: 60 }));
    const start = zonedInstant("2027-02-01", zone, 17);
    expect(claimDueReminders(zone, start - 61 * 60_000).map((due) => due.id)).not.toContain(event.id);
    expect(claimDueReminders(zone, start - 59 * 60_000).map((due) => due.id)).toContain(event.id);
    expect(claimDueReminders(zone, start - 58 * 60_000).map((due) => due.id)).not.toContain(event.id);

    const late = addEvent(resolve({ title: "Missed", date: "2027-02-01", start: "09:00", remind: 30 }));
    expect(claimDueReminders(zone, zonedInstant("2027-02-01", zone, 11)).map((due) => due.id)).not.toContain(late.id);
    expect(listEvents(zonedInstant("2027-02-01", zone, 12)).some((listed) => listed.id === late.id)).toBe(true);
  });

  it("repeats weekly at the same local time across daylight saving, and reminds each week", () => {
    const soccer = addEvent(resolve({ title: "Soccer", date: "2027-03-08", start: "17:00", repeat: "weekly", until: "2027-03-22", remind: 30 }));
    const all = expandEvent(soccer, Date.parse("2027-03-01T00:00:00Z"), Date.parse("2027-04-30T00:00:00Z"), zone);
    // DST starts March 14 in Chicago: 23:00 UTC before, 22:00 UTC after, 5 PM local both times; until is the last day
    expect(all.map((item) => item.start)).toEqual([Date.parse("2027-03-08T23:00:00Z"), Date.parse("2027-03-15T22:00:00Z"), Date.parse("2027-03-22T22:00:00Z")]);
    expect(familyIcs([soccer], "Family", zone)).toContain("RRULE:FREQ=WEEKLY;UNTIL=");

    const week2 = Date.parse("2027-03-15T22:00:00Z");
    expect(claimDueReminders(zone, week2 - 29 * 60_000).map((due) => due.start)).toContain(week2);
    expect(claimDueReminders(zone, week2 - 28 * 60_000).map((due) => due.id)).not.toContain(soccer.id);
    expect(claimDueReminders(zone, Date.parse("2027-03-22T21:31:00Z")).map((due) => due.start)).toContain(Date.parse("2027-03-22T22:00:00Z"));
    removeEvent(soccer.id);
  });

  it("edits one field and keeps the rest; moving keeps the length", () => {
    const event = addEvent(resolve({ title: "Dentist", date: "2027-01-05", start: "15:00", end: "16:30", who: "Catalina", remind: 60 }));
    const moved = reviseEvent(event, { date: "2027-01-06", start: "09:00" }, zone);
    expect(moved.success && moved.data).toMatchObject({ title: "Dentist", who: "Catalina", remind: 60, start: zonedInstant("2027-01-06", zone, 9), end: zonedInstant("2027-01-06", zone, 10, 30) });
    const cleared = reviseEvent(event, { remind: null, who: null, start: null }, zone);
    expect(cleared.success && cleared.data).toMatchObject({ remind: null, who: "", allDay: true, start: "2027-01-05" });
    expect(reviseEvent(event, { date: "nope" }, zone).success).toBe(false);
  });

  it("restores a backup over whatever is there", () => {
    const kept = addEvent(resolve({ title: "Keep me", date: "2027-05-01" }));
    const backup = JSON.parse(JSON.stringify(exportAll()));
    removeEvent(kept.id);
    addEvent(resolve({ title: "Added later", date: "2027-05-02" }));
    restoreAll(backup);
    expect(getEvent(kept.id)?.title).toBe("Keep me");
    expect(listEvents(Date.parse("2027-04-01T00:00:00Z")).some((listed) => listed.title === "Added later")).toBe(false);
  });

  it("finds night windows that wrap past midnight", () => {
    expect([inWindow("23:00", "22:00", "06:00"), inWindow("05:59", "22:00", "06:00"), inWindow("06:00", "22:00", "06:00"), inWindow("13:00", "12:00", "14:00")]).toEqual([true, true, false, true]);
  });
});

it("month grid covers whole weeks from Sunday", () => {
  expect(monthGrid("2026-12-23")).toEqual({ start: "2026-11-29", count: 35 });
  expect(monthGrid("2026-08-31")).toEqual({ start: "2026-07-26", count: 42 });
  expect(monthGrid("2026-02-10")).toEqual({ start: "2026-02-01", count: 28 });
});

it("lays overlapping events side by side", () => {
  // 9-10 and 9:30-11 overlap, 10:30-12 overlaps the second only, 13-14 stands alone
  const laid = columns([{ start: 540, end: 600 }, { start: 570, end: 660 }, { start: 630, end: 720 }, { start: 780, end: 840 }]);
  expect(laid.map(({ col, cols }) => ({ col, cols }))).toEqual([
    { col: 0, cols: 2 },
    { col: 1, cols: 2 },
    { col: 0, cols: 2 },
    { col: 0, cols: 1 },
  ]);
});
