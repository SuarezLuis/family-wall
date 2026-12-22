import { z } from "zod";
import { db } from "./db";
import { validTimezone } from "./time";

// Google's "Secret address in iCal format" (or any .ics feed); webcal:// is the same feed over https
const feedUrl = z
  .string()
  .trim()
  .transform((url) => url.replace(/^webcal:\/\//i, "https://"))
  .pipe(z.url({ protocol: /^https?$/, error: "Use the calendar's https:// or webcal:// iCal address" }));

export const calendarSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1, "Give each calendar a name").max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  url: feedUrl,
  countdowns: z.boolean().default(false),
});

// Whose events are whose: the wall shows each person's name in their color
export const personSchema = z.object({
  name: z.string().trim().min(1, "Give each person a name").max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});

export const settingsSchema = z.object({
  title: z.string().trim().max(40).default("Family Wall"),
  calendars: z.array(calendarSchema).max(20).default([]),
  timezone: z.string().refine(validTimezone, "Unknown timezone").default("UTC"),
  clock: z.enum(["12", "24"]).default("12"),
  unit: z.enum(["F", "C"]).default("F"),
  place: z.string().trim().max(100).default(""),
  // The wall goes dark between these ("HH:MM", both or neither)
  nightFrom: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).default(""),
  nightTo: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).default(""),
  people: z.array(personSchema).max(12).default([]),
  stores: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  familyName: z.string().trim().min(1).max(40).default("Family"),
  familyColor: z.string().regex(/^#[0-9a-f]{6}$/i).default("#f59e0b"),
  // Wall's Telegram bot, for reminders. Secret, like the calendar addresses: never under /api/wall
  telegramToken: z.string().trim().max(100).default(""),
  // An ntfy topic, e.g. https://ntfy.sh/our-family-abc or a self-hosted one. Anyone with the URL can read it
  ntfyUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).default(""),
  telegramChats: z.array(z.string().trim().regex(/^-?\d+$/, "Telegram chat ids are numbers")).max(10).default([]),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
});

export type Calendar = z.infer<typeof calendarSchema>;
export type Person = z.infer<typeof personSchema>;
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULTS: Settings = settingsSchema.parse({});

const storedRow = z.object({ json: z.string() });

export const loadSettings = (): Settings => {
  const row = db.prepare("SELECT json FROM settings WHERE id = 1").get();
  if (row === undefined) return DEFAULTS;
  return settingsSchema.parse(JSON.parse(storedRow.parse(row).json));
};

export const saveSettings = (settings: Settings) => {
  db.prepare("INSERT INTO settings (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(JSON.stringify(settings));
  return settings;
};
