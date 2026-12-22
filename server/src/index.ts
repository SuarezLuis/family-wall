import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { z } from "zod";
import { calendarBoard, refreshCalendars, startCalendarSync } from "./calendar";
import { addEvent, eventInput, familyIcs, listEvents, removeEvent, resolveEvent } from "./family";
import { addGrocery, clearDoneGroceries, listGroceries, listMeals, MEALS, removeGrocery, setGroceryDone, setMeal } from "./kitchen";
import { loadSettings, saveSettings, settingsSchema } from "./settings";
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
    stores: settings.stores,
    groceries: listGroceries(),
    lunches: listMeals("lunch", board.today, 7),
    dinners: listMeals("dinner", board.today, 7),
  };
};

export type WallResponse = Awaited<ReturnType<typeof wall>>;

app.get("/api/wall", wall);

// The same board as plain text, for an agent
app.get("/api/wall/summary", async (_request, reply) => reply.type("text/plain; charset=utf-8").send(summarize(await wall())));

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

app.post("/api/wall/events", async (request, reply) => {
  const parsed = eventInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
  const { people, timezone } = loadSettings();
  const who = parsed.data.who && people.find((person) => person.name.toLowerCase() === parsed.data.who.toLowerCase())?.name;
  if (who === undefined) return reply.code(400).send({ error: `No one called "${parsed.data.who}". Family: ${people.map((person) => person.name).join(", ") || "none set up"}` });
  return addEvent(resolveEvent({ ...parsed.data, who }, timezone));
});

app.delete("/api/wall/events/:id", async (request, reply) => {
  const id = idParam.safeParse(request.params);
  if (!id.success) return reply.code(400).send({ error: "Bad event id" });
  if (!removeEvent(id.data.id)) return reply.code(404).send({ error: "No family event with that id" });
  return { ok: true };
});

// For phones to subscribe to (webcal://…/api/wall/family.ics)
app.get("/api/wall/family.ics", async (_request, reply) => reply.type("text/calendar; charset=utf-8").send(familyIcs(listEvents(), loadSettings().familyName)));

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
