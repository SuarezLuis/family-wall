import ICAL from "ical.js";
import { validTimezone, zonedInstant } from "./time";

// One occurrence. All-day ones carry dates ("YYYY-MM-DD", end exclusive); timed ones epoch ms
export type Occurrence =
  | { title: string; location: string; allDay: true; start: string; end: string }
  | { title: string; location: string; allDay: false; start: number; end: number };

const MAX_STEPS = 20_000;

const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (time: ICAL.Time) => `${time.year}-${pad(time.month)}-${pad(time.day)}`;

// A time with no usable zone (floating, or a TZID the feed never defined) is read in its TZID if that's a
// real IANA name, else in the family's timezone
const instantOf = (time: ICAL.Time, fallbackZone: string) => {
  const tzid = time.zone?.tzid;
  if (tzid && tzid !== "floating") return time.toJSDate().getTime();
  const named = (time as ICAL.Time & { timezone?: string }).timezone;
  const zone = named && validTimezone(named) ? named : fallbackZone;
  return zonedInstant(dateOf(time), zone, time.hour, time.minute, time.second);
};

const cancelled = (event: ICAL.Event) => String(event.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

const occurrence = (event: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null, zone: string): Occurrence => {
  const title = event.summary?.trim() || "(No title)";
  const location = event.location?.trim() ?? "";
  if (start.isDate) {
    const last = end && end.compare(start) > 0 ? end : null;
    const next = start.clone();
    next.day += 1;
    return { title, location, allDay: true, start: dateOf(start), end: last ? dateOf(last) : dateOf(next) };
  }
  const from = instantOf(start, zone);
  return { title, location, allDay: false, start: from, end: end ? Math.max(from, instantOf(end, zone)) : from };
};

const overlaps = (item: Occurrence, from: number, to: number, zone: string) => {
  const start = item.allDay ? zonedInstant(item.start, zone) : item.start;
  const end = item.allDay ? zonedInstant(item.end, zone) : item.end;
  return start < to && (end > from || (end === start && start >= from));
};

// Every occurrence of every event in an .ics feed that touches [from, to)
export const expandFeed = (text: string, from: number, to: number, zone: string): Occurrence[] => {
  const root = new ICAL.Component(ICAL.parse(text));
  const events = root.getAllSubcomponents("vevent").map((component) => new ICAL.Event(component));
  const masters = new Map<string, ICAL.Event>();
  const loose: ICAL.Event[] = [];
  for (const event of events) if (!event.isRecurrenceException()) masters.set(event.uid, event);
  for (const event of events) {
    if (!event.isRecurrenceException()) continue;
    const master = masters.get(event.uid);
    if (master?.isRecurring()) master.relateException(event);
    else loose.push(event);
  }

  const found: Occurrence[] = [];
  const keep = (event: ICAL.Event, item: Occurrence) => {
    if (!cancelled(event) && overlaps(item, from, to, zone)) found.push(item);
  };

  for (const event of [...masters.values(), ...loose]) {
    if (!event.startDate) continue;
    if (!event.isRecurring()) {
      keep(event, occurrence(event, event.startDate, event.endDate ?? null, zone));
      continue;
    }
    const iterator = event.iterator();
    for (let step = 0, next = iterator.next(); next && step < MAX_STEPS; step++, next = iterator.next()) {
      const details = event.getOccurrenceDetails(next);
      const item = occurrence(details.item, details.startDate, details.endDate, zone);
      // Occurrences come in start order; an exception moved later still lands in the window check
      if ((next.isDate ? zonedInstant(dateOf(next), zone) : instantOf(next, zone)) >= to + 31 * 86_400_000) break;
      keep(details.item, item);
    }
  }
  return found;
};
