import type { Countdown, Day, FeedStatus } from "./calendar";
import type { Grocery, Meal } from "./kitchen";
import { dateIn } from "./time";
import type { Person } from "./settings";
import type { Weather } from "./weather";

type Board = {
  today: string;
  timezone: string;
  clock: "12" | "24";
  unit: "F" | "C";
  days: Day[];
  countdowns: Countdown[];
  calendars: FeedStatus[];
  weather: Weather | null;
  lunches: Meal[];
  dinners: Meal[];
  people: Person[];
  stores: string[];
  groceries: Grocery[];
  history?: { lunches: Meal[]; dinners: Meal[] };
};

const dayName = (date: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(Date.parse(`${date}T12:00:00Z`));

// The board as plain text for an agent (OpenClaw): local times, calendar names, grocery ids
export const summarize = (board: Board) => {
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: board.clock === "12" ? "h12" : "h23", timeZone: board.timezone });
  const names = new Map(board.calendars.map((calendar) => [calendar.id, calendar.name]));
  const sky = new Map((board.weather?.days ?? []).map((day) => [day.date, day]));
  const lunches = new Map(board.lunches.map((lunch) => [lunch.date, lunch.meal]));
  const dinners = new Map(board.dinners.map((dinner) => [dinner.date, dinner.meal]));
  const lines = [`Today is ${dayName(board.today)} (${board.today}), timezone ${board.timezone}.`];
  lines.push(`Events marked [${names.get("family") ?? "Family"} #id] are on the family calendar, which you can add to and remove from; the others are read-only.`);

  if (board.people.length > 0) lines.push(`Family members (for "who"): ${board.people.map((person) => person.name).join(", ")}.`);
  if (board.weather) lines.push(`Weather now: ${Math.round(board.weather.temperature)}°${board.unit}.`);
  const broken = board.calendars.filter((calendar) => calendar.error);
  if (broken.length > 0) lines.push(`Calendars that couldn't be read: ${broken.map((calendar) => `${calendar.name} (${calendar.error})`).join("; ")}.`);

  for (const day of board.days) {
    const forecast = sky.get(day.date);
    const head = `${dayName(day.date)} (${day.date})${forecast ? `, high ${Math.round(forecast.high)}° low ${Math.round(forecast.low)}°${forecast.rain !== null ? `, ${forecast.rain}% rain` : ""}` : ""}`;
    lines.push("", `## ${head}`);
    for (const event of day.events) {
      const who = names.get(event.calendar) ?? event.calendar;
      const when = event.allDay
        ? "all day"
        : `${dateIn(event.start, board.timezone) === day.date ? time.format(event.start) : "(continues)"}–${time.format(event.end)}`;
      const own = event.id === undefined ? "" : ` #${event.id}`;
      const reminder = event.remind === undefined || event.remind === null ? "" : `, reminder ${event.remind} min before`;
      const unit = { daily: "days", weekly: "weeks", monthly: "months", yearly: "years" };
      const repeats = event.repeat ? `, repeats ${event.every && event.every > 1 ? `every ${event.every} ${unit[event.repeat]}` : event.repeat}${event.until ? ` until ${event.until}` : ""}` : "";
      const forWhom = event.who ? ` (for ${event.who})` : "";
      const notes = event.notes ? `; notes: ${event.notes.replace(/\s*\n\s*/g, " / ")}` : "";
      lines.push(`- ${when}: ${event.title}${forWhom} [${who}${own}]${event.location ? ` at ${event.location}` : ""}${reminder}${repeats}${notes}`);
    }
    if (day.events.length === 0) lines.push("- nothing on the calendar");
    lines.push(`- lunch: ${lunches.get(day.date) || "not set"}`, `- dinner: ${dinners.get(day.date) || "not set"}`);
  }

  if (board.history) {
    const past = board.history.lunches.map((lunch, i) => ({ date: lunch.date, lunch: lunch.meal, dinner: board.history?.dinners[i]?.meal ?? "" }));
    const eaten = past.filter((day) => day.lunch || day.dinner);
    lines.push("", "## Meals, last 4 weeks");
    for (const day of eaten) lines.push(`- ${dayName(day.date)}: ${[day.lunch && `lunch ${day.lunch}`, day.dinner && `dinner ${day.dinner}`].filter(Boolean).join("; ")}`);
    if (eaten.length === 0) lines.push("- none recorded");
  }

  lines.push("", "## Countdowns");
  for (const countdown of board.countdowns) lines.push(`- ${countdown.title}: ${countdown.days === 0 ? "today" : `in ${countdown.days} days`} (${countdown.date})`);
  if (board.countdowns.length === 0) lines.push("- none");

  lines.push("", "## Groceries (id: item, store)");
  if (board.stores.length > 0) lines.push(`Stores: ${board.stores.join(", ")}. Items with no store can be bought anywhere.`);
  for (const item of board.groceries) lines.push(`- ${item.id}: ${item.name}${item.store ? `, ${item.store}` : ""}${item.done ? " (checked off)" : ""}`);
  if (board.groceries.length === 0) lines.push("- the list is empty");

  return `${lines.join("\n")}\n`;
};
