import { describe, expect, it } from "vitest";
import { addEvent, claimDueReminders, eventInput, familyIcs, listEvents, resolveEvent } from "./family";
import { expandFeed } from "./ical";
import { zonedInstant } from "./time";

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
    const back = expandFeed(familyIcs(events, "Family", now), now, now + 30 * 86_400_000, zone);
    expect(back).toEqual(events.map(({ id: _, remind: __, who: ___, notes: ____, ...event }) => event));
  });

  it("puts whose event it is in the title and notes in the description", () => {
    const event = { ...resolve({ title: "Doctor", date: "2027-01-05", start: "10:00", who: "Catalina", notes: "Bring the shot card" }), id: 3 };
    expect(event).toMatchObject({ who: "Catalina", notes: "Bring the shot card" });
    const ics = familyIcs([event], "Family");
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
});
