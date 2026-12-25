import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { z } from "zod";
import { calendarBoard, calendarDays, refreshCalendars, startCalendarSync } from "./calendar";
import { addEvent, eventInput, familyIcs, getEvent, listEvents, removeEvent, resolveEvent, reviseEvent, updateEvent } from "./family";
import { backupSchema, exportAll, restoreAll } from "./backup";
import { addGrocery, clearDoneGroceries, listGroceries, listMeals, MEALS, removeGrocery, setGroceryDone, setMeal } from "./kitchen";
import { loadSettings, saveSettings, settingsSchema, type Person } from "./settings";
import { addDays } from "./time";
import { notify, startReminders } from "./notify";
import { summarize } from "./summary";
import { geocode, readWeather, type Weather } from "./weather";

const port = Number(process.env.PORT ?? 4680);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`PORT must be a positive integer, got "${process.env.PORT}"`);
}

const app = Fastify({ logger: true, disableRequestLogging: true });

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Settings hold the calendars' secret addresses, so only the signed-in page reads them.
// Everything under /api/wall is open to the wall screen (Umbrel skips its login there) and never includes them.
app.get("/api/settings", async () => loadSettings());

app.put("/api/settings", async (request, reply) => {
  const parsed = settingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
  const before = loadSettings();
  let located = { place: parsed.data.place, latitude: null as number | null, longitude: null as number | null };
  if (located.place && located.place === before.place && before.latitude !== null) located = { ...before };
  else if (located.place) {
    try {
      located = await geocode(located.place);
    } catch (error) {
      return reply.code(400).send({ error: `Weather: ${message(error)}` });
    }
  }
  const saved = saveSettings({ ...parsed.data, place: located.place, latitude: located.latitude, longitude: located.longitude });
  await refreshCalendars(saved);
  return saved;
});

const wall = async () => {
  const settings = loadSettings();
  let weather: Weather | null = null;
  let weatherError: string | null = null;
  try {
    weather = await readWeather(settings);
  } catch (error) {
    weatherError = message(error);
  }
  const board = calendarBoard(settings);
  return {
    title: settings.title,
    timezone: settings.timezone,
    clock: settings.clock,
    unit: settings.unit,
    place: settings.place,
    ...board,
    weather,
    weatherError,
    people: settings.people,
    nightFrom: settings.nightFrom,
    nightTo: settings.nightTo,
    stores: settings.stores,
    groceries: listGroceries(),
    lunches: listMeals("lunch", board.today, 7),
    dinners: listMeals("dinner", board.today, 7),
  };
};

export type WallResponse = Awaited<ReturnType<typeof wall>>;

app.get("/api/wall", wall);

// The same board as plain text, for an agent
app.get("/api/wall/summary", async (_request, reply) => {
  const board = await wall();
  const from = addDays(board.today, -28);
  const history = { lunches: listMeals("lunch", from, 28), dinners: listMeals("dinner", from, 28) };
  return reply.type("text/plain; charset=utf-8").send(summarize({ ...board, history }));
});

// GET /api/wall/days?from=YYYY-MM-DD&count=N: the day and month views away from this week
const daysQuery = z.object({ from: z.iso.date(), count: z.coerce.number().int().min(1).max(42) });
app.get("/api/wall/days", async (request, reply) => {
  const query = daysQuery.safeParse(request.query);
  if (!query.success) return reply.code(400).send({ error: "Give from=YYYY-MM-DD and count=1..42" });
  const { from, count } = query.data;
  return { days: calendarDays(loadSettings(), from, count), lunches: listMeals("lunch", from, count), dinners: listMeals("dinner", from, count) };
});

export type DaysResponse = { days: ReturnType<typeof calendarDays>; lunches: ReturnType<typeof listMeals>; dinners: ReturnType<typeof listMeals> };

const groceryName = z.object({ name: z.string().trim().min(1).max(80), store: z.string().trim().max(30).default("") });
const groceryDone = z.object({ done: z.boolean() });
const idParam = z.object({ id: z.coerce.number().int().positive() });
const dateParam = z.object({ date: z.iso.date() });
const meal = z.object({ meal: z.string().trim().max(120) });

app.post("/api/wall/groceries", async (request, reply) => {
  const parsed = groceryName.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Type what to buy" });
  const { stores } = loadSettings();
  const store = parsed.data.store && stores.find((name) => name.toLowerCase() === parsed.data.store.toLowerCase());
  if (store === undefined) return reply.code(400).send({ error: `No store called "${parsed.data.store}". Stores: ${stores.join(", ") || "none set up"}` });
  addGrocery(parsed.data.name, store);
  return listGroceries();
});

app.patch("/api/wall/groceries/:id", async (request, reply) => {
  const id = idParam.safeParse(request.params);
  const body = groceryDone.safeParse(request.body);
  if (!id.success || !body.success) return reply.code(400).send({ error: "Bad grocery update" });
  if (!setGroceryDone(id.data.id, body.data.done)) return reply.code(404).send({ error: "That item is gone" });
  return listGroceries();
});

app.delete("/api/wall/groceries/:id", async (request, reply) => {
  const id = idParam.safeParse(request.params);
  if (!id.success) return reply.code(400).send({ error: "Bad grocery id" });
  removeGrocery(id.data.id);
  return listGroceries();
});

app.post("/api/wall/groceries/clear", async () => {
  clearDoneGroceries();
  return listGroceries();
});

// PUT /api/wall/lunches/:date and /api/wall/dinners/:date
for (const kind of ["lunch", "dinner"] as const) {
  app.put(`/api/wall/${MEALS[kind]}/:date`, async (request, reply) => {
    const date = dateParam.safeParse(request.params);
    const body = meal.safeParse(request.body);
    if (!date.success || !body.success) return reply.code(400).send({ error: `Bad ${kind}` });
    setMeal(kind, date.data.date, body.data.meal);
    return { ok: true };
  });
}

// A family member's name as settings spell it; undefined when there's no one by that name
const personNamed = (who: string, people: Person[]) => (who ? people.find((person) => person.name.toLowerCase() === who.trim().toLowerCase())?.name : "");
const noSuchPerson = (who: string, people: Person[]) => ({ error: `No one called "${who}". Family: ${people.map((person) => person.name).join(", ") || "none set up"}` });

app.post("/api/wall/events", async (request, reply) => {
  const parsed = eventInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
  const { people, timezone } = loadSettings();
  const who = personNamed(parsed.data.who, people);
  if (who === undefined) return reply.code(400).send(noSuchPerson(parsed.data.who, people));
  return addEvent(resolveEvent({ ...parsed.data, who }, timezone));
});

// Change some of an event's fields (a repeating event changes as a whole); null clears one
app.patch("/api/wall/events/:id", async (request, reply) => {
  const id = idParam.safeParse(request.params);
  if (!id.success) return reply.code(400).send({ error: "Bad event id" });
  const old = getEvent(id.data.id);
  if (!old) return reply.code(404).send({ error: "No family event with that id" });
  const changes = z.record(z.string(), z.unknown()).safeParse(request.body);
  if (!changes.success) return reply.code(400).send({ error: "Send the fields to change as a JSON object" });
  const { people, timezone } = loadSettings();
  if (typeof changes.data.who === "string") {
    const who = personNamed(changes.data.who, people);
    if (who === undefined) return reply.code(400).send(noSuchPerson(changes.data.who, people));
    changes.data.who = who;
  }
  const revised = reviseEvent(old, changes.data, timezone);
  if (!revised.success) return reply.code(400).send({ error: z.prettifyError(revised.error) });
  return updateEvent(old.id, revised.data);
});

app.delete("/api/wall/events/:id", async (request, reply) => {
  const id = idParam.safeParse(request.params);
  if (!id.success) return reply.code(400).send({ error: "Bad event id" });
  if (!removeEvent(id.data.id)) return reply.code(404).send({ error: "No family event with that id" });
  return { ok: true };
});

// For phones to subscribe to (webcal://…/api/wall/family.ics)
app.get("/api/wall/family.ics", async (_request, reply) => reply.type("text/calendar; charset=utf-8").send(familyIcs(listEvents(), loadSettings().familyName, loadSettings().timezone)));

// Everything typed into Family Wall as one file. It holds the secrets too, so it stays behind the login
app.get("/api/backup", async (_request, reply) =>
  reply.header("content-disposition", `attachment; filename="family-wall-${new Date().toISOString().slice(0, 10)}.json"`).send(exportAll()),
);

app.post("/api/restore", { bodyLimit: 20 * 1024 * 1024 }, async (request, reply) => {
  const parsed = backupSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "That isn't a Family Wall backup" });
  restoreAll(parsed.data);
  await refreshCalendars(loadSettings());
  return { ok: true };
});

// The settings page's "Send a test" button: tries every reminder channel with the settings on screen
app.post("/api/notify-test", async (request, reply) => {
  const parsed = settingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
  const results = await notify(parsed.data, "✅ Family Wall reminders reach you here.");
  if (results.length === 0) return reply.code(400).send({ error: "Set up Telegram or ntfy first" });
  const failed = results.filter((result) => result.status === "rejected").map((result) => String(result.reason));
  if (failed.length > 0) return reply.code(502).send({ error: failed.join("; ") });
  return { sent: results.length };
});

// One page app: /wall and / both load index.html
const web = fileURLToPath(new URL("../../web/dist", import.meta.url));
if (existsSync(web)) {
  await app.register(fastifyStatic, { root: web });
  app.setNotFoundHandler((request, reply) => {
    if (request.method !== "GET" || request.url.startsWith("/api/")) return reply.code(404).send({ error: "Not found" });
    return reply.sendFile("index.html");
  });
}

startCalendarSync(loadSettings);
startReminders(loadSettings, (message) => app.log.warn(message));
await app.listen({ host: "0.0.0.0", port });
