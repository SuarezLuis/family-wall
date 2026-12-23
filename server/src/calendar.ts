import { expandEvent, listEvents, toInput, type EventInput, type FamilyEvent } from "./family";
import { expandFeed, type Occurrence } from "./ical";
import type { Calendar, Settings } from "./settings";
import { addDays, dateIn, daysBetween, startOfDay } from "./time";

// The family calendar's own events carry their details, and `form`: the whole series as an edit starts from it
export type WallEvent = Occurrence & { calendar: string } & Partial<Omit<FamilyEvent, keyof Occurrence>> & { form?: EventInput };
export type Day = { date: string; events: WallEvent[] };
export type Countdown = { title: string; calendar: string; date: string; days: number };
export type FeedStatus = { id: string; name: string; color: string; error: string | null; fetchedAt: number | null };

const DAY = 86_400_000;
const REFRESH_MS = 5 * 60_000;
const AHEAD_DAYS = 100;
// far enough back for the first row of the month grid
const BEHIND_DAYS = 42;

type Feed = { url: string; fetchedAt: number | null; error: string | null; items: Occurrence[] };
const feeds = new Map<string, Feed>();

// fetch() only says "fetch failed"; the reason (DNS, refused, TLS) is on its cause
const reason = (error: unknown) => {
  const cause = error instanceof Error ? (error.cause as { code?: string; message?: string } | undefined) : undefined;
  const base = error instanceof Error ? error.message : String(error);
  return cause ? `${base} (${cause.code ?? cause.message})` : base;
};

const fetchFeed = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { accept: "text/calendar" } }).catch((error: unknown) => {
    throw new Error(`couldn't reach it: ${reason(error)}`);
  });
  if (!response.ok) throw new Error(`answered HTTP ${response.status}`);
  const text = await response.text();
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("didn't send an iCal feed; check the address");
  return text;
};

const refreshOne = async (calendar: Calendar, zone: string) => {
  const feed = feeds.get(calendar.id);
  const kept = feed?.url === calendar.url ? feed : { url: calendar.url, fetchedAt: null, error: null, items: [] };
  try {
    const now = Date.now();
    const items = expandFeed(await fetchFeed(calendar.url), now - BEHIND_DAYS * DAY, now + AHEAD_DAYS * DAY, zone);
    feeds.set(calendar.id, { url: calendar.url, fetchedAt: now, error: null, items });
  } catch (error) {
    // Keep what the wall already shows; a feed that's down for a minute shouldn't blank the week
    feeds.set(calendar.id, { ...kept, error: error instanceof Error ? error.message : String(error) });
  }
};

let running: Promise<void> | null = null;
export const refreshCalendars = (settings: Settings) => {
  for (const id of feeds.keys()) if (!settings.calendars.some((calendar) => calendar.id === id)) feeds.delete(id);
  running ??= Promise.all(settings.calendars.map((calendar) => refreshOne(calendar, settings.timezone))).then(() => {
    running = null;
  });
  return running;
};

export const startCalendarSync = (load: () => Settings) => {
  void refreshCalendars(load());
  setInterval(() => void refreshCalendars(load()), REFRESH_MS).unref();
};

export const feedStatus = (settings: Settings): FeedStatus[] =>
  settings.calendars.map(({ id, name, color }) => {
    const feed = feeds.get(id);
    return { id, name, color, error: feed?.error ?? null, fetchedAt: feed?.fetchedAt ?? null };
  });

const allEvents = (settings: Settings): WallEvent[] =>
  settings.calendars.flatMap((calendar) => (feeds.get(calendar.id)?.items ?? []).map((item) => ({ ...item, calendar: calendar.id })));

const sortKey = (event: WallEvent, zone: string) => (event.allDay ? startOfDay(event.start, zone) - 1 : event.start);

// count days starting today, each with the events that touch it: all-day first, then by start time
export const buildDays = (events: WallEvent[], today: string, count: number, zone: string): Day[] =>
  Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i);
    const from = startOfDay(date, zone);
    const to = startOfDay(addDays(date, 1), zone);
    const touching = events.filter((event) =>
      event.allDay ? event.start <= date && date < event.end : event.start < to && (event.end > from || (event.end === event.start && event.start >= from)),
    );
    touching.sort((a, b) => Number(b.allDay) - Number(a.allDay) || sortKey(a, zone) - sortKey(b, zone) || a.title.localeCompare(b.title));
    return { date, events: touching };
  });

// The next date of each title on countdown calendars, soonest first
export const buildCountdowns = (events: WallEvent[], calendars: Calendar[], today: string, zone: string, limit = 8): Countdown[] => {
  const counted = new Set(calendars.filter((calendar) => calendar.countdowns).map((calendar) => calendar.id));
  const soonest = new Map<string, Countdown>();
  for (const event of events) {
    if (!counted.has(event.calendar)) continue;
    const date = event.allDay ? event.start : dateIn(event.start, zone);
    const days = daysBetween(today, date);
    if (days < 0) continue;
    const key = `${event.calendar}\n${event.title}`;
    const known = soonest.get(key);
    if (!known || days < known.days) soonest.set(key, { title: event.title, calendar: event.calendar, date, days });
  }
  return [...soonest.values()].sort((a, b) => a.days - b.days || a.title.localeCompare(b.title)).slice(0, limit);
};

// The month grid as Google shows it: whole weeks, Sunday first, covering the month of `today`
export const monthGrid = (today: string) => {
  const first = `${today.slice(0, 8)}01`;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const length = daysBetween(first, `${addDays(first, 31).slice(0, 8)}01`);
  return { start: addDays(first, -lead), count: Math.ceil((lead + length) / 7) * 7 };
};

export const FAMILY_ID = "family";

export const calendarBoard = (settings: Settings, now = Date.now()) => {
  const today = dateIn(now, settings.timezone);
  const zone = settings.timezone;
  const family = listEvents(now).flatMap((event) =>
    expandEvent(event, now - BEHIND_DAYS * DAY, now + AHEAD_DAYS * DAY, zone).map((occurrence) => ({ ...occurrence, calendar: FAMILY_ID, form: toInput(event, zone) })),
  );
  const events = [...allEvents(settings), ...family];
  const grid = monthGrid(today);
  return {
    today,
    month: buildDays(events, grid.start, grid.count, zone),
    days: buildDays(events, today, 7, settings.timezone),
    countdowns: buildCountdowns(events, settings.calendars, today, settings.timezone),
    calendars: [{ id: FAMILY_ID, name: settings.familyName, color: settings.familyColor, error: null, fetchedAt: now }, ...feedStatus(settings)],
  };
};
