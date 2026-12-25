// Calendar days ("YYYY-MM-DD") in the family's timezone, without a date library

const DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatter = (timeZone: string) => {
  let found = formatters.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, found);
  }
  return found;
};

const wallClock = (ts: number, timeZone: string) => {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(ts).map((part) => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
};

// How far the zone's clock is ahead of UTC at ts, in ms
const offsetAt = (ts: number, timeZone: string) => {
  const c = wallClock(ts, timeZone);
  return Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second) - (ts - (((ts % 1000) + 1000) % 1000));
};

export const validTimezone = (timeZone: string) => {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
};

export const dateIn = (ts: number, timeZone: string) => {
  const c = wallClock(ts, timeZone);
  return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
};

const utcOf = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
};

export const addDays = (date: string, days: number) => new Date(utcOf(date) + days * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) => Math.round((utcOf(to) - utcOf(from)) / DAY);

// The instant a wall-clock time happens in the zone; checked twice because the offset can change that day (DST)
export const zonedInstant = (date: string, timeZone: string, hour = 0, minute = 0, second = 0) => {
  const guess = utcOf(date) + ((hour * 60 + minute) * 60 + second) * 1000;
  const first = guess - offsetAt(guess, timeZone);
  return guess - offsetAt(first, timeZone);
};

// "HH:MM" on the zone's 24-hour clock
export const clockIn = (ts: number, timeZone: string) => {
  const c = wallClock(ts, timeZone);
  return `${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`;
};

// Whether "HH:MM" falls in [from, to); a window like 22:00-06:00 wraps past midnight
export const inWindow = (time: string, from: string, to: string) => (from <= to ? from <= time && time < to : time >= from || time < to);

export const startOfDay = (date: string, timeZone: string) => zonedInstant(date, timeZone);

// The month grid as Google shows it: whole weeks, Sunday first, covering the month of `date`
export const monthGrid = (date: string) => {
  const first = `${date.slice(0, 8)}01`;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const length = daysBetween(first, `${addDays(first, 31).slice(0, 8)}01`);
  return { start: addDays(first, -lead), count: Math.ceil((lead + length) / 7) * 7 };
};

// Side-by-side columns for overlapping intervals, as a day timeline lays them out: each gets its column and the column count of its overlapping group
export const columns = <T extends { start: number; end: number }>(items: T[]) => {
  const placed = items.map((item) => ({ ...item, col: 0, cols: 1 }));
  const order = [...placed].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: typeof placed = [];
  let ends: number[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    for (const item of group) item.cols = ends.length;
    group = [];
    ends = [];
  };
  for (const item of order) {
    if (item.start >= groupEnd) {
      close();
      groupEnd = -Infinity;
    }
    let col = ends.findIndex((free) => free <= item.start);
    if (col < 0) col = ends.push(item.end) - 1;
    else ends[col] = item.end;
    item.col = col;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  }
  close();
  return placed;
};
