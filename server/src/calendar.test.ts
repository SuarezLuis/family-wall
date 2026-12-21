import { describe, expect, it } from "vitest";
import { buildCountdowns, buildDays, type WallEvent } from "./calendar";
import { expandFeed } from "./ical";
import { startOfDay } from "./time";

const ZONE = "America/Chicago";

// Shaped like Google's secret iCal feed: a weekly series with one moved and one cancelled week,
// an all-day birthday that repeats yearly, and a timed event in a zone the feed never defines
const FEED = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
BEGIN:VTIMEZONE
TZID:America/Chicago
BEGIN:DAYLIGHT
TZOFFSETFROM:-0600
TZOFFSETTO:-0500
TZNAME:CDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0500
TZOFFSETTO:-0600
TZNAME:CST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:soccer@example
DTSTART;TZID=America/Chicago:20261201T170000
DTEND;TZID=America/Chicago:20261201T180000
RRULE:FREQ=WEEKLY;BYDAY=TU
EXDATE;TZID=America/Chicago:20261215T170000
SUMMARY:Soccer practice
LOCATION:Field 3
END:VEVENT
BEGIN:VEVENT
UID:soccer@example
RECURRENCE-ID;TZID=America/Chicago:20261222T170000
DTSTART;TZID=America/Chicago:20261223T090000
DTEND;TZID=America/Chicago:20261223T100000
SUMMARY:Soccer practice (moved)
END:VEVENT
BEGIN:VEVENT
UID:bday@example
DTSTART;VALUE=DATE:20100104
DTEND;VALUE=DATE:20100105
RRULE:FREQ=YEARLY
SUMMARY:Mia's birthday
END:VEVENT
BEGIN:VEVENT
UID:dentist@example
DTSTART;TZID=US/Made-Up:20261221T080000
DTEND;TZID=US/Made-Up:20261221T083000
SUMMARY:Dentist
END:VEVENT
BEGIN:VEVENT
UID:gone@example
DTSTART:20261221T150000Z
DTEND:20261221T160000Z
STATUS:CANCELLED
SUMMARY:Cancelled thing
END:VEVENT
END:VCALENDAR`.replaceAll("\n", "\r\n");

const from = startOfDay("2026-12-14", ZONE);
const to = startOfDay("2027-01-10", ZONE);
const items = expandFeed(FEED, from, to, ZONE);
const titles = (date: string, events: WallEvent[]) => buildDays(events, date, 1, ZONE)[0]?.events.map((event) => event.title);
const all = items.map((item) => ({ ...item, calendar: "family" }) as WallEvent);

describe("expandFeed", () => {
  it("skips excluded weeks and follows a moved week", () => {
    expect(titles("2026-12-15", all)).toEqual([]);
    expect(titles("2026-12-22", all)).toEqual([]);
    expect(titles("2026-12-23", all)).toEqual(["Soccer practice (moved)"]);
    expect(titles("2026-12-29", all)).toEqual(["Soccer practice"]);
  });

  it("reads times in the feed's zone", () => {
    const practice = all.find((event) => event.title === "Soccer practice" && !event.allDay);
    expect(practice && !practice.allDay && new Date(practice.start).toISOString()).toBe("2026-12-29T23:00:00.000Z");
  });

  it("reads an undefined zone in the family's timezone and drops cancelled events", () => {
    const dentist = all.find((event) => event.title === "Dentist");
    expect(dentist && !dentist.allDay && new Date(dentist.start).toISOString()).toBe("2026-12-21T14:00:00.000Z");
    expect(all.some((event) => event.title === "Cancelled thing")).toBe(false);
  });

  it("repeats all-day events as dates", () => {
    expect(all.filter((event) => event.title === "Mia's birthday")).toMatchObject([{ allDay: true, start: "2027-01-04", end: "2027-01-05" }]);
  });
});

describe("buildDays", () => {
  it("puts a late-evening event on its local day, all-day events first", () => {
    const events: WallEvent[] = [
      { calendar: "a", title: "Late", location: "", allDay: false, start: Date.parse("2026-12-22T05:30:00Z"), end: Date.parse("2026-12-22T05:45:00Z") },
      { calendar: "a", title: "Trip", location: "", allDay: true, start: "2026-12-20", end: "2026-12-23" },
    ];
    expect(titles("2026-12-21", events)).toEqual(["Trip", "Late"]);
    expect(titles("2026-12-22", events)).toEqual(["Trip"]);
    expect(titles("2026-12-23", events)).toEqual([]);
  });

  it("keeps a day 23 hours long when the clocks change", () => {
    const day = startOfDay("2027-03-15", ZONE) - startOfDay("2027-03-14", ZONE);
    expect(day).toBe(23 * 3_600_000);
  });
});

describe("buildCountdowns", () => {
  it("counts days to the next date of each title on countdown calendars", () => {
    const calendars = [
      { id: "family", name: "Family", color: "#ff0000", url: "https://example.com/a.ics", countdowns: true },
      { id: "work", name: "Work", color: "#0000ff", url: "https://example.com/b.ics", countdowns: false },
    ];
    const events = [...all, { ...all[0]!, calendar: "work", title: "Standup" }];
    const countdowns = buildCountdowns(events, calendars, "2026-12-21", ZONE);
    expect(countdowns.find((countdown) => countdown.title === "Mia's birthday")).toEqual({ title: "Mia's birthday", calendar: "family", date: "2027-01-04", days: 14 });
    expect(countdowns.some((countdown) => countdown.title === "Standup")).toBe(false);
    expect(countdowns.filter((countdown) => countdown.title === "Soccer practice")).toHaveLength(1);
  });
});
