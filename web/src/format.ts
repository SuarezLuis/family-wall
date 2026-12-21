import { dateIn } from "@family-wall/server/time";

const cache = new Map<string, Intl.DateTimeFormat>();
const fmt = (key: string, options: Intl.DateTimeFormatOptions) => {
  let found = cache.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(undefined, options);
    cache.set(key, found);
  }
  return found;
};

// "YYYY-MM-DD" names, read as calendar dates so the browser's own zone never shifts them
const utcDate = (date: string) => Date.parse(`${date}T12:00:00Z`);
export const weekday = (date: string, style: "long" | "short" = "short") => fmt(`wd-${style}`, { weekday: style, timeZone: "UTC" }).format(utcDate(date));
export const monthDay = (date: string) => fmt("md", { month: "long", day: "numeric", timeZone: "UTC" }).format(utcDate(date));
export const dayNumber = (date: string) => Number(date.slice(8, 10));

export const clockTime = (ts: number, timeZone: string, clock: "12" | "24") =>
  fmt(`t-${timeZone}-${clock}`, { hour: "numeric", minute: "2-digit", hourCycle: clock === "12" ? "h12" : "h23", timeZone }).format(ts);

// "5:30 PM" for something starting that day; "until 9 AM" for something that began before it
export const eventTime = (start: number, end: number, day: string, timeZone: string, clock: "12" | "24") =>
  dateIn(start, timeZone) === day ? clockTime(start, timeZone, clock) : `until ${clockTime(end, timeZone, clock)}`;

export { dateIn };
