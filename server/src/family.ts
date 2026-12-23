import { z } from "zod";
import { db } from "./db";
import { expandFeed, type Occurrence } from "./ical";
import { addDays, clockIn, dateIn, daysBetween, zonedInstant } from "./time";

// The family's own calendar, kept here. The agent adds events in local date and 24-hour time
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");
export const REPEATS = ["daily", "weekly", "monthly", "yearly"] as const;
export const eventInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    date: z.iso.date(),
    start: clock.optional(),
    end: clock.optional(),
    endDate: z.iso.date().optional(),
    location: z.string().trim().max(200).default(""),
    who: z.string().trim().max(40).default(""),
    notes: z.string().trim().max(1000).default(""),
    remind: z.number().int().min(0).max(10_080).nullable().default(null),
    repeat: z.enum(REPEATS).optional(),
    every: z.number().int().min(1).max(52).default(1),
    until: z.iso.date().optional(),
  })
  .refine((event) => !event.end || event.start, "An end time needs a start time")
  .refine((event) => !event.endDate || event.endDate >= event.date, "endDate is before date")
  .refine((event) => !event.until || event.until >= event.date, "until is before date");
export type EventInput = z.input<typeof eventInput>;

type Repeat = { repeat: (typeof REPEATS)[number] | null; every: number; until: string | null };
export type NewEvent = Occurrence & Repeat & { who: string; notes: string; remind: number | null };
export type FamilyEvent = NewEvent & { id: number };

const DAY = 86_400_000;
// longer than the month grid reaches back
const KEEP_PAST_MS = 45 * DAY;
const HOUR = 3_600_000;
const hm = (time: string) => time.split(":").map(Number) as [number, number];

// All-day events keep dates (end exclusive); timed ones become instants in the family's timezone
export const resolveEvent = (input: z.output<typeof eventInput>, zone: string): NewEvent => {
  const base = {
    title: input.title,
    location: input.location,
    who: input.who,
    notes: input.notes,
    remind: input.remind,
    repeat: input.repeat ?? null,
    every: input.every,
    until: input.until ?? null,
  };
  if (!input.start) return { ...base, allDay: true, start: input.date, end: addDays(input.endDate ?? input.date, 1) };
  const start = zonedInstant(input.date, zone, ...hm(input.start));
  if (!input.end) return { ...base, allDay: false, start, end: start + HOUR };
  const endDay = input.endDate ?? (input.end <= input.start ? addDays(input.date, 1) : input.date);
  return { ...base, allDay: false, start, end: zonedInstant(endDay, zone, ...hm(input.end)) };
};

// The reverse, so an edit can change one field and keep the rest
export const toInput = (event: FamilyEvent, zone: string): EventInput => {
  const base = {
    title: event.title,
    location: event.location,
    who: event.who,
    notes: event.notes,
    remind: event.remind,
    ...(event.repeat ? { repeat: event.repeat, every: event.every } : {}),
    ...(event.until ? { until: event.until } : {}),
  };
  if (event.allDay) {
    const last = addDays(event.end, -1);
    return { ...base, date: event.start, ...(last !== event.start ? { endDate: last } : {}) };
  }
  const date = dateIn(event.start, zone);
  const start = clockIn(event.start, zone);
  const end = clockIn(event.end, zone);
  const endDay = dateIn(event.end, zone);
  // resolveEvent reads an end at or before the start as the next day; say endDate only when that guess is wrong
  return { ...base, date, start, end, ...(endDay !== (end <= start ? addDays(date, 1) : date) ? { endDate: endDay } : {}) };
};

// An edit: the fields sent replace the event's, null clears one. Moving the date or start without saying a new
// end keeps the event's length
export const reviseEvent = (old: FamilyEvent, changes: Record<string, unknown>, zone: string) => {
  const merged: Record<string, unknown> = { ...toInput(old, zone), ...changes };
  const moved = ("date" in changes || "start" in changes) && changes.end == null && changes.endDate == null;
  if (moved) {
    delete merged.end;
    delete merged.endDate;
  }
  for (const [key, value] of Object.entries(merged)) if (value === null && key !== "remind") delete merged[key];
  const parsed = eventInput.safeParse(merged);
  if (!parsed.success) return parsed;
  const next = resolveEvent(parsed.data, zone);
  if (moved && next.allDay && old.allDay) next.end = addDays(next.start, daysBetween(old.start, old.end));
  if (moved && !next.allDay && !old.allDay) next.end = next.start + (old.end - old.start);
  return { success: true as const, data: next };
};

type Row = {
  id: number;
  title: string;
  location: string;
  who: string;
  notes: string;
  all_day: number;
  start_at: string | number;
  end_at: string | number;
  remind: number | null;
  repeats: Repeat["repeat"];
  repeat_every: number;
  repeat_until: string | null;
  reminded_for?: string | null;
};
const fromRow = (row: Row): FamilyEvent => {
  const base = {
    id: row.id,
    title: row.title,
    location: row.location,
    who: row.who,
    notes: row.notes,
    remind: row.remind,
    repeat: row.repeats,
    every: row.repeat_every,
    until: row.repeat_until,
  };
  return row.all_day ? { ...base, allDay: true, start: String(row.start_at), end: String(row.end_at) } : { ...base, allDay: false, start: Number(row.start_at), end: Number(row.end_at) };
};
const COLUMNS = "id, title, location, who, notes, all_day, start_at, end_at, remind, repeats, repeat_every, repeat_until";
const values = (event: NewEvent) =>
  [event.title, event.location, event.who, event.notes, event.allDay ? 1 : 0, event.start, event.end, event.remind, event.repeat, event.every, event.until] as const;

export const addEvent = (event: NewEvent): FamilyEvent => {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO events (title, location, who, notes, all_day, start_at, end_at, remind, repeats, repeat_every, repeat_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(...values(event));
  return { ...event, id: Number(lastInsertRowid) };
};

// An edited event may remind again
export const updateEvent = (id: number, event: NewEvent): FamilyEvent => {
  db.prepare(
    "UPDATE events SET title = ?, location = ?, who = ?, notes = ?, all_day = ?, start_at = ?, end_at = ?, remind = ?, repeats = ?, repeat_every = ?, repeat_until = ?, reminded_at = NULL, reminded_for = NULL WHERE id = ?",
  ).run(...values(event), id);
  return { ...event, id };
};

export const getEvent = (id: number) => {
  const row = db.prepare(`SELECT ${COLUMNS} FROM events WHERE id = ?`).get(id) as Row | undefined;
  return row ? fromRow(row) : null;
};

// "Catalina: Dentist" where it has to be one line (phone calendars, reminders)
export const eventLabel = (event: { title: string; who?: string }) => (event.who ? `${event.who}: ${event.title}` : event.title);

export const removeEvent = (id: number) => db.prepare("DELETE FROM events WHERE id = ?").run(id).changes > 0;

// Events that ended a month ago drop off; repeating ones once their last date is a month gone
export const listEvents = (now = Date.now()): FamilyEvent[] => {
  const cutoff = dateIn(now - KEEP_PAST_MS, "UTC");
  db.prepare(
    "DELETE FROM events WHERE (repeats IS NULL AND ((all_day = 0 AND end_at < ?) OR (all_day = 1 AND end_at < ?))) OR (repeats IS NOT NULL AND repeat_until < ?)",
  ).run(now - KEEP_PAST_MS, cutoff, cutoff);
  return (db.prepare(`SELECT ${COLUMNS} FROM events ORDER BY start_at, id`).all() as Row[]).map(fromRow);
};

// Timed events remind `remind` minutes before they start; all-day ones count back from 8:00 that morning
export const reminderAt = (event: FamilyEvent, zone: string) =>
  event.remind === null ? null : (event.allDay ? zonedInstant(event.start, zone, 8) : event.start) - event.remind * 60_000;

const endOf = (event: FamilyEvent, zone: string) => (event.allDay ? zonedInstant(event.end, zone) : event.end);

const icsText = (text: string) => text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
const icsDate = (date: string) => date.replaceAll("-", "");
const icsInstant = (ts: number) => new Date(ts).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsLocal = (ts: number, zone: string) => `${icsDate(dateIn(ts, zone))}T${clockIn(ts, zone).replace(":", "")}00`;

// Repeating timed events are written in local time (TZID), so they stay at 5 PM across daylight saving
const vevent = (event: FamilyEvent, zone: string, now: number) => {
  const lines = ["BEGIN:VEVENT", `UID:family-wall-${event.id}`, `DTSTAMP:${icsInstant(now)}`];
  if (event.allDay) lines.push(`DTSTART;VALUE=DATE:${icsDate(event.start)}`, `DTEND;VALUE=DATE:${icsDate(event.end)}`);
  else if (event.repeat) lines.push(`DTSTART;TZID=${zone}:${icsLocal(event.start, zone)}`, `DTEND;TZID=${zone}:${icsLocal(event.end, zone)}`);
  else lines.push(`DTSTART:${icsInstant(event.start)}`, `DTEND:${icsInstant(event.end)}`);
  if (event.repeat) {
    const until = event.until && (event.allDay ? icsDate(event.until) : icsInstant(zonedInstant(addDays(event.until, 1), zone) - 1000));
    lines.push(`RRULE:FREQ=${event.repeat.toUpperCase()}${event.every > 1 ? `;INTERVAL=${event.every}` : ""}${until ? `;UNTIL=${until}` : ""}`);
  }
  lines.push(`SUMMARY:${icsText(eventLabel(event))}`);
  if (event.location) lines.push(`LOCATION:${icsText(event.location)}`);
  if (event.notes) lines.push(`DESCRIPTION:${icsText(event.notes)}`);
  lines.push("END:VEVENT");
  return lines;
};

// A repeating event as its occurrences touching [from, to), through the same expansion as Google's feeds
export const expandEvent = (event: FamilyEvent, from: number, to: number, zone: string): FamilyEvent[] => {
  if (!event.repeat) return [event];
  const text = ["BEGIN:VCALENDAR", "VERSION:2.0", ...vevent(event, zone, 0), "END:VCALENDAR"].join("\r\n");
  return expandFeed(text, from, to, zone).map((occurrence) => ({ ...event, allDay: occurrence.allDay, start: occurrence.start, end: occurrence.end }) as FamilyEvent);
};

// Reminders whose time has come, for occurrences not over yet. Claiming marks them sent first: a failed send
// isn't retried, so nobody gets the same reminder every minute
export const claimDueReminders = (zone: string, now = Date.now()): FamilyEvent[] => {
  const rows = db.prepare(`SELECT ${COLUMNS}, reminded_for FROM events WHERE remind IS NOT NULL`).all() as Row[];
  const due: FamilyEvent[] = [];
  for (const row of rows) {
    const event = fromRow(row);
    const occurrence = expandEvent(event, now, now + (event.remind ?? 0) * 60_000 + 2 * DAY, zone)
      .filter((item) => (reminderAt(item, zone) ?? Infinity) <= now && now < endOf(item, zone))
      .at(-1);
    if (!occurrence || row.reminded_for === String(occurrence.start)) continue;
    db.prepare("UPDATE events SET reminded_at = ?, reminded_for = ? WHERE id = ?").run(now, String(occurrence.start), event.id);
    due.push(occurrence);
  }
  return due;
};

// The calendar as an iCal feed phones can subscribe to.
// ponytail: lines aren't folded at 75 octets; Apple and Google accept long lines, fold if a client chokes
export const familyIcs = (events: FamilyEvent[], name: string, zone: string, now = Date.now()) =>
  `${["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//family-wall//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(name)}`, ...events.flatMap((event) => vevent(event, zone, now)), "END:VCALENDAR"].join("\r\n")}\r\n`;
