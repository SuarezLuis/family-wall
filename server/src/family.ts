import { z } from "zod";
import { db } from "./db";
import type { Occurrence } from "./ical";
import { addDays, dateIn, zonedInstant } from "./time";

// The family's own calendar, kept here. The agent adds events in local date and 24-hour time
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");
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
  })
  .refine((event) => !event.end || event.start, "An end time needs a start time")
  .refine((event) => !event.endDate || event.endDate >= event.date, "endDate is before date");

export type NewEvent = Occurrence & { who: string; notes: string; remind: number | null };
export type FamilyEvent = NewEvent & { id: number };

const KEEP_PAST_MS = 30 * 86_400_000;
const HOUR = 3_600_000;
const hm = (time: string) => time.split(":").map(Number) as [number, number];

// All-day events keep dates (end exclusive); timed ones become instants in the family's timezone
export const resolveEvent = (input: z.output<typeof eventInput>, zone: string): NewEvent => {
  const base = { title: input.title, location: input.location, who: input.who, notes: input.notes, remind: input.remind };
  if (!input.start) return { ...base, allDay: true, start: input.date, end: addDays(input.endDate ?? input.date, 1) };
  const start = zonedInstant(input.date, zone, ...hm(input.start));
  if (!input.end) return { ...base, allDay: false, start, end: start + HOUR };
  const endDay = input.endDate ?? (input.end <= input.start ? addDays(input.date, 1) : input.date);
  return { ...base, allDay: false, start, end: zonedInstant(endDay, zone, ...hm(input.end)) };
};

type Row = { id: number; title: string; location: string; who: string; notes: string; all_day: number; start_at: string | number; end_at: string | number; remind: number | null };
const fromRow = (row: Row): FamilyEvent => {
  const base = { id: row.id, title: row.title, location: row.location, who: row.who, notes: row.notes, remind: row.remind };
  return row.all_day ? { ...base, allDay: true, start: String(row.start_at), end: String(row.end_at) } : { ...base, allDay: false, start: Number(row.start_at), end: Number(row.end_at) };
};
const COLUMNS = "id, title, location, who, notes, all_day, start_at, end_at, remind";

export const addEvent = (event: NewEvent): FamilyEvent => {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO events (title, location, who, notes, all_day, start_at, end_at, remind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(event.title, event.location, event.who, event.notes, event.allDay ? 1 : 0, event.start, event.end, event.remind);
  return { ...event, id: Number(lastInsertRowid) };
};

// "Catalina: Dentist" where it has to be one line (phone calendars, reminders)
export const eventLabel = (event: { title: string; who?: string }) => (event.who ? `${event.who}: ${event.title}` : event.title);

export const removeEvent = (id: number) => db.prepare("DELETE FROM events WHERE id = ?").run(id).changes > 0;

// Events that ended a month ago drop off
export const listEvents = (now = Date.now()): FamilyEvent[] => {
  db.prepare("DELETE FROM events WHERE (all_day = 0 AND end_at < ?) OR (all_day = 1 AND end_at < ?)").run(now - KEEP_PAST_MS, dateIn(now - KEEP_PAST_MS, "UTC"));
  return (db.prepare(`SELECT ${COLUMNS} FROM events ORDER BY start_at, id`).all() as Row[]).map(fromRow);
};

// Timed events remind `remind` minutes before they start; all-day ones count back from 8:00 that morning
export const reminderAt = (event: FamilyEvent, zone: string) =>
  event.remind === null ? null : (event.allDay ? zonedInstant(event.start, zone, 8) : event.start) - event.remind * 60_000;

const endOf = (event: FamilyEvent, zone: string) => (event.allDay ? zonedInstant(event.end, zone) : event.end);

// Reminders whose time has come, for events not over yet. Claiming marks them sent first: a failed send
// isn't retried, so nobody gets the same reminder every minute
export const claimDueReminders = (zone: string, now = Date.now()): FamilyEvent[] => {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM events WHERE remind IS NOT NULL AND reminded_at IS NULL`).all() as Row[];
  const due = rows.map(fromRow).filter((event) => (reminderAt(event, zone) ?? Infinity) <= now && now < endOf(event, zone));
  for (const event of due) db.prepare("UPDATE events SET reminded_at = ? WHERE id = ?").run(now, event.id);
  return due;
};

const icsText = (text: string) => text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
const icsDate = (date: string) => date.replaceAll("-", "");
const icsInstant = (ts: number) => new Date(ts).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// The calendar as an iCal feed phones can subscribe to.
// ponytail: lines aren't folded at 75 octets; Apple and Google accept long lines, fold if a client chokes
export const familyIcs = (events: FamilyEvent[], name: string, now = Date.now()) => {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//family-wall//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(name)}`];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", `UID:family-wall-${event.id}`, `DTSTAMP:${icsInstant(now)}`);
    if (event.allDay) lines.push(`DTSTART;VALUE=DATE:${icsDate(event.start)}`, `DTEND;VALUE=DATE:${icsDate(event.end)}`);
    else lines.push(`DTSTART:${icsInstant(event.start)}`, `DTEND:${icsInstant(event.end)}`);
    lines.push(`SUMMARY:${icsText(eventLabel(event))}`);
    if (event.location) lines.push(`LOCATION:${icsText(event.location)}`);
    if (event.notes) lines.push(`DESCRIPTION:${icsText(event.notes)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
};
