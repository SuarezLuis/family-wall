import type { EventInput } from "@family-wall/server/family";
import type { MealKind } from "@family-wall/server/kitchen";
import type { DaysResponse, WallResponse } from "@family-wall/server/index";
import { addDays, clockIn, columns, inWindow, monthGrid, zonedInstant } from "@family-wall/server/time";
import { Button, Group, Modal, SegmentedControl, Select, Stack, Switch, Text, Textarea, TextInput } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { addEvent, deleteEvent, fetchDays, fetchWall, setMeal, updateEvent } from "./api";
import { clockTime, dateIn, dayNumber, eventTime, monthDay, weekday } from "./format";
import { Groceries } from "./Groceries";
import { weatherIcon } from "./weatherIcons";

const useNow = () => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

type View = "day" | "week" | "month";
const VIEWS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const Header = ({ data, view, onView }: { data: WallResponse; view: View; onView: (view: View) => void }) => {
  const now = useNow();
  const weather = data.weather;
  const current = weather ? weatherIcon(weather.code, weather.isDay) : null;
  const today = weather?.days[0];
  return (
    <header className="wall-header">
      <div className="wall-now">
        <span className="wall-clock">{clockTime(now, data.timezone, data.clock)}</span>
        <span className="wall-date">
          {weekday(data.today, "long")}, {monthDay(data.today)}
        </span>
      </div>
      <div className="wall-center">
        <span className="wall-title">{data.title}</span>
        <SegmentedControl size="xs" data={VIEWS} value={view} onChange={(next) => onView(next as View)} />
      </div>
      {weather && current && (
        <div className="wall-weather">
          <span className="wall-weather-icon" title={current.label}>
            {current.icon}
          </span>
          <span className="wall-weather-temp">{Math.round(weather.temperature)}°</span>
          {today && (
            <span className="wall-muted">
              {current.label} · H {Math.round(today.high)}° L {Math.round(today.low)}°
            </span>
          )}
        </div>
      )}
      {!weather && data.weatherError && <div className="wall-muted wall-weather">Weather: {data.weatherError}</div>}
    </header>
  );
};

type MealPick = { kind: MealKind; date: string; meal: string };
const MEAL_LABEL = { lunch: "Lunch", dinner: "Dinner" };

const MealEditor = ({ pick, onClose }: { pick: MealPick | null; onClose: () => void }) => {
  const meal = pick?.meal ?? "";
  const [value, setValue] = useState(meal);
  const queryClient = useQueryClient();
  useEffect(() => setValue(meal), [meal, pick]);
  const save = async (next: string) => {
    if (pick) await setMeal(pick.kind, pick.date, next);
    await queryClient.invalidateQueries();
    onClose();
  };
  return (
    <Modal opened={pick !== null} onClose={onClose} title={pick ? `${MEAL_LABEL[pick.kind]}, ${weekday(pick.date, "long")} ${monthDay(pick.date)}` : ""} centered size="lg">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(value.trim());
        }}
      >
        <TextInput size="lg" data-autofocus placeholder="Tacos, leftovers, pizza night…" value={value} onChange={(event) => setValue(event.currentTarget.value)} />
        <Group justify="space-between" mt="md">
          <Button variant="subtle" color="red" size="lg" onClick={() => void save("")} disabled={!meal}>
            Clear
          </Button>
          <Button type="submit" size="lg">
            Save
          </Button>
        </Group>
      </form>
    </Modal>
  );
};

type Picked = { event: WallResponse["days"][number]["events"][number]; date: string };

// What the event form edits: an existing family event (id, form) or a new one on a day
type Editing = { id?: number; form?: EventInput; date: string };
type Draft = { title: string; who: string; date: string; allDay: boolean; start: string; end: string; location: string; notes: string; repeat: string; remind: string };

const REPEAT_OPTIONS = [
  { value: "none", label: "Doesn't repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];
const REMIND_OPTIONS = [
  { value: "none", label: "No reminder" },
  { value: "0", label: "When it starts" },
  { value: "15", label: "15 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

const draftOf = ({ form, date }: Editing): Draft => ({
  title: form?.title ?? "",
  who: form?.who ?? "",
  date: form?.date ?? date,
  allDay: form ? !form.start : false,
  start: form?.start ?? "09:00",
  end: form?.end ?? "",
  location: form?.location ?? "",
  notes: form?.notes ?? "",
  repeat: form?.repeat ?? "none",
  remind: form?.remind === null || form?.remind === undefined ? "none" : String(form.remind),
});

// null clears a field on an edit; a new event just leaves it out
const changesOf = (draft: Draft) => ({
  title: draft.title,
  who: draft.who || null,
  date: draft.date,
  location: draft.location,
  notes: draft.notes,
  repeat: draft.repeat === "none" ? null : draft.repeat,
  remind: draft.remind === "none" ? null : Number(draft.remind),
  ...(draft.allDay ? { start: null, end: null } : { start: draft.start, end: draft.end || null, endDate: null }),
});

const EventForm = ({ editing, data, onClose }: { editing: Editing | null; data: WallResponse; onClose: () => void }) => {
  const [draft, setDraft] = useState<Draft>(() => draftOf({ date: data.today }));
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!editing) return;
    setDraft(draftOf(editing));
    setError("");
    setConfirmDelete(false);
  }, [editing]);
  const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));
  const done = async () => {
    await queryClient.invalidateQueries();
    onClose();
  };
  const save = async () => {
    try {
      const changes = changesOf(draft);
      if (editing?.id !== undefined) await updateEvent(editing.id, changes);
      else await addEvent(Object.fromEntries(Object.entries(changes).filter(([key, value]) => value !== null || key === "remind")) as EventInput);
      await done();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const remove = async () => {
    if (editing?.id === undefined) return;
    if (!confirmDelete) return setConfirmDelete(true);
    await deleteEvent(editing.id).then(done, (failure: unknown) => setError(String(failure)));
  };
  const remindOptions = REMIND_OPTIONS.some((option) => option.value === draft.remind) ? REMIND_OPTIONS : [...REMIND_OPTIONS, { value: draft.remind, label: `${draft.remind} minutes before` }];
  return (
    <Modal opened={editing !== null} onClose={onClose} title={editing?.id === undefined ? "New event" : "Edit event"} centered size="lg">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          <TextInput size="lg" label="What" required data-autofocus value={draft.title} onChange={(event) => set({ title: event.currentTarget.value })} />
          {data.people.length > 0 && (
            <Select size="lg" label="Who" placeholder="Everyone" clearable data={data.people.map((person) => person.name)} value={draft.who || null} onChange={(who) => set({ who: who ?? "" })} />
          )}
          <Group grow align="end">
            <TextInput size="lg" type="date" label="Day" required value={draft.date} onChange={(event) => set({ date: event.currentTarget.value })} />
            <Switch size="lg" label="All day" checked={draft.allDay} onChange={(event) => set({ allDay: event.currentTarget.checked })} mb="sm" />
          </Group>
          {!draft.allDay && (
            <Group grow>
              <TextInput size="lg" type="time" label="Starts" required value={draft.start} onChange={(event) => set({ start: event.currentTarget.value })} />
              <TextInput size="lg" type="time" label="Ends" value={draft.end} onChange={(event) => set({ end: event.currentTarget.value })} />
            </Group>
          )}
          <TextInput size="lg" label="Where" value={draft.location} onChange={(event) => set({ location: event.currentTarget.value })} />
          <Textarea size="lg" label="Notes" autosize minRows={2} value={draft.notes} onChange={(event) => set({ notes: event.currentTarget.value })} />
          <Group grow>
            <Select size="lg" label="Repeats" data={REPEAT_OPTIONS} allowDeselect={false} value={draft.repeat} onChange={(repeat) => set({ repeat: repeat ?? "none" })} />
            <Select size="lg" label="Reminder" data={remindOptions} allowDeselect={false} value={draft.remind} onChange={(remind) => set({ remind: remind ?? "none" })} />
          </Group>
          {editing?.form?.repeat && <Text c="dimmed">Changes apply to every time it repeats.</Text>}
          {error && <Text c="red">{error}</Text>}
          <Group justify="space-between">
            {editing?.id !== undefined ? (
              <Button size="lg" color="red" variant={confirmDelete ? "filled" : "subtle"} onClick={() => void remove()}>
                {confirmDelete ? "Tap again to delete" : "Delete"}
              </Button>
            ) : (
              <span />
            )}
            <Group>
              <Button size="lg" variant="default" onClick={onClose}>
                Cancel
              </Button>
              <Button size="lg" type="submit">
                Save
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
};

const EventDetails = ({ pick, data, onClose, onEdit }: { pick: Picked | null; data: WallResponse; onClose: () => void; onEdit: (editing: Editing) => void }) => {
  const event = pick?.event;
  const calendar = data.calendars.find((c) => c.id === event?.calendar);
  return (
    <Modal opened={pick !== null} onClose={onClose} title={event?.title ?? ""} centered size="lg">
      {pick && event && (
        <div className="wall-details">
          <div>
            {weekday(pick.date, "long")} {monthDay(pick.date)}, {event.allDay ? "all day" : eventTime(event.start, event.end, pick.date, data.timezone, data.clock)}
          </div>
          {event.who && <div>For {event.who}</div>}
          {event.location && <div>📍 {event.location}</div>}
          {event.notes && <div className="wall-details-notes">{event.notes}</div>}
          {event.repeat && <div>🔁 Every {event.every && event.every > 1 ? `${event.every} ` : ""}{{ daily: "day", weekly: "week", monthly: "month", yearly: "year" }[event.repeat]}{event.every && event.every > 1 ? "s" : ""}</div>}
          {calendar && <div className="wall-muted">{calendar.name}</div>}
          {event.id !== undefined && (
            <Group justify="flex-end">
              <Button size="lg" variant="default" onClick={() => event.id !== undefined && onEdit({ id: event.id, form: event.form, date: pick.date })}>
                Edit
              </Button>
            </Group>
          )}
        </div>
      )}
    </Modal>
  );
};

const Week = ({ data, onMeal, onEvent, onAdd }: { data: WallResponse; onMeal: (pick: MealPick) => void; onEvent: (pick: Picked) => void; onAdd: (date: string) => void }) => {
  const colors = new Map(data.calendars.map((calendar) => [calendar.id, calendar.color]));
  const people = new Map(data.people.map((person) => [person.name, person.color]));
  const forecast = new Map((data.weather?.days ?? []).map((day) => [day.date, day]));
  const meals = { lunch: new Map(data.lunches.map((lunch) => [lunch.date, lunch.meal])), dinner: new Map(data.dinners.map((dinner) => [dinner.date, dinner.meal])) };
  return (
    <section className="wall-week">
      {data.days.map((day, index) => {
        const sky = forecast.get(day.date);
        // Today drops what's already over, so the evening still fits
        const now = Date.now();
        const shown = index === 0 ? day.events.filter((event) => event.allDay || event.end > now || (event.end === event.start && event.start > now - 3_600_000)) : day.events;
        const earlier = day.events.length - shown.length;
        return (
          <div key={day.date} className={index === 0 ? "wall-day wall-today" : "wall-day"}>
            <div className="wall-day-head">
              <span className="wall-day-name">{index === 0 ? "Today" : weekday(day.date)}</span>
              <span className="wall-day-number">{dayNumber(day.date)}</span>
              {sky && (
                <span className="wall-day-sky">
                  {weatherIcon(sky.code).icon} {Math.round(sky.high)}°<span className="wall-muted">/{Math.round(sky.low)}°</span>
                </span>
              )}
              <button type="button" className="wall-day-add" aria-label={`Add an event ${index === 0 ? "today" : `on ${weekday(day.date, "long")}`}`} onClick={() => onAdd(day.date)}>
                +
              </button>
            </div>
            <div className="wall-events">
              {day.events.length === 0 && <div className="wall-muted wall-empty">Nothing planned</div>}
              {earlier > 0 && <div className="wall-muted">{earlier === 1 ? "1 earlier event" : `${earlier} earlier events`}</div>}
              {shown.length === 0 && earlier > 0 && <div className="wall-muted wall-empty">That's all for today</div>}
              {shown.map((event, i) => {
                const color = colors.get(event.calendar) ?? "#888888";
                return event.allDay ? (
                  <button key={i} type="button" className="wall-event wall-event-allday" style={{ background: `${color}cc` }} onClick={() => onEvent({ event, date: day.date })}>
                    {event.who && <span className="wall-event-who">{event.who} · </span>}
                    {event.title}
                  </button>
                ) : (
                  <button key={i} type="button" className="wall-event" style={{ borderLeftColor: color }} onClick={() => onEvent({ event, date: day.date })}>
                    <div className="wall-event-time">{eventTime(event.start, event.end, day.date, data.timezone, data.clock)}</div>
                    <div className="wall-event-title">
                      {event.who && (
                        <span className="wall-event-who" style={{ color: people.get(event.who) }}>
                          {event.who} ·{" "}
                        </span>
                      )}
                      {event.title}
                    </div>
                    {event.location && index === 0 && <div className="wall-muted wall-event-where">{event.location}</div>}
                  </button>
                );
              })}
            </div>
            <div className="wall-meals">
              {(["lunch", "dinner"] as const).map((kind) => {
                const meal = meals[kind].get(day.date) ?? "";
                return (
                  <button key={kind} type="button" className={meal ? "wall-meal" : "wall-meal wall-meal-empty"} onClick={() => onMeal({ kind, date: day.date, meal })}>
                    {kind === "lunch" ? "🥪" : "🍽"} {meal || `Add ${kind}`}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
};

const useDays = (from: string, count: number) => useQuery({ queryKey: ["days", from, count], queryFn: () => fetchDays(from, count), refetchInterval: 60_000, placeholderData: (previous) => previous });

const Nav = ({ label, onStep, onToday }: { label: string; onStep: (step: number) => void; onToday?: () => void }) => (
  <div className="wall-nav">
    <button type="button" aria-label="Back" onClick={() => onStep(-1)}>
      ‹
    </button>
    <button type="button" aria-label="Forward" onClick={() => onStep(1)}>
      ›
    </button>
    <span className="wall-nav-label">{label}</span>
    {onToday && (
      <button type="button" className="wall-nav-today" onClick={onToday}>
        Today
      </button>
    )}
  </div>
);

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const hourLabel = (hour: number, clock: "12" | "24") => (clock === "12" ? `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}` : `${hour}:00`);

const DayView = ({
  data,
  date,
  onDate,
  onMeal,
  onEvent,
  onAdd,
}: {
  data: WallResponse;
  date: string;
  onDate: (date: string) => void;
  onMeal: (pick: MealPick) => void;
  onEvent: (pick: Picked) => void;
  onAdd: (date: string) => void;
}) => {
  useNow();
  const query = useDays(date, 1);
  const day = query.data?.days[0];
  const colors = new Map(data.calendars.map((calendar) => [calendar.id, calendar.color]));
  const people = new Map(data.people.map((person) => [person.name, person.color]));
  const zone = data.timezone;
  const dayStart = zonedInstant(date, zone);
  const dayEnd = zonedInstant(addDays(date, 1), zone);
  // wall-clock minutes, so a DST day still lines up with its hour labels
  const minute = (ts: number) => (ts <= dayStart ? 0 : ts >= dayEnd ? 1440 : minutesOf(clockIn(ts, zone)));
  const timed = columns(
    (day?.events ?? []).filter((event) => !event.allDay).map((event) => {
      const start = minute(event.start);
      return { event, start, end: Math.max(minute(event.end), start + 30) };
    }),
  );
  const first = Math.min(7, ...timed.map((item) => Math.floor(item.start / 60)));
  const last = Math.max(21, ...timed.map((item) => Math.ceil(item.end / 60)));
  const span = (last - first) * 60;
  const at = (minutes: number) => `${((minutes - first * 60) / span) * 100}%`;
  const now = Date.now();
  const isToday = date === data.today;
  const meals = query.data ? { lunch: query.data.lunches[0]?.meal ?? "", dinner: query.data.dinners[0]?.meal ?? "" } : null;
  return (
    <section className={isToday ? "wall-day wall-today wall-dayview" : "wall-day wall-dayview"}>
      <div className="wall-day-head">
        <Nav label={isToday ? `Today, ${monthDay(date)}` : `${weekday(date, "long")}, ${monthDay(date)}`} onStep={(step) => onDate(addDays(date, step))} onToday={isToday ? undefined : () => onDate(data.today)} />
        <button type="button" className="wall-day-add" aria-label={`Add an event on ${monthDay(date)}`} onClick={() => onAdd(date)}>
          +
        </button>
      </div>
      <div className="wall-allday">
        {(day?.events ?? [])
          .filter((event) => event.allDay)
          .map((event, i) => (
            <button key={i} type="button" className="wall-event wall-event-allday" style={{ background: `${colors.get(event.calendar) ?? "#888888"}cc` }} onClick={() => onEvent({ event, date })}>
              {event.who && <span className="wall-event-who">{event.who} · </span>}
              {event.title}
            </button>
          ))}
      </div>
      <div className="wall-timeline">
        {Array.from({ length: last - first }, (_, i) => (
          <div key={i} className="wall-hour" style={{ top: at((first + i) * 60) }}>
            {hourLabel(first + i, data.clock)}
          </div>
        ))}
        {timed.map(({ event, start, end, col, cols }, i) => {
          return (
            <button
              key={i}
              type="button"
              className="wall-event"
              style={{
                borderLeftColor: colors.get(event.calendar) ?? "#888888",
                top: at(start),
                height: `calc(${at(end)} - ${at(start)} - 2px)`,
                left: `calc(4.5em + (100% - 4.5em) * ${col / cols})`,
                width: `calc((100% - 4.5em) / ${cols} - 0.3em)`,
              }}
              onClick={() => onEvent({ event, date })}
            >
              <span className="wall-event-time">{eventTime(event.start, event.end, date, zone, data.clock)} </span>
              {event.who && (
                <span className="wall-event-who" style={{ color: people.get(event.who) }}>
                  {event.who} ·{" "}
                </span>
              )}
              <span className="wall-event-title">{event.title}</span>
              {event.location && <div className="wall-muted wall-event-where">{event.location}</div>}
            </button>
          );
        })}
        {isToday && now > dayStart && now < dayEnd && <div className="wall-now-line" style={{ top: at(minute(now)) }} />}
      </div>
      {meals && (
        <div className="wall-meals wall-meals-row">
          {(["lunch", "dinner"] as const).map((kind) => (
            <button key={kind} type="button" className={meals[kind] ? "wall-meal" : "wall-meal wall-meal-empty"} onClick={() => onMeal({ kind, date, meal: meals[kind] })}>
              {kind === "lunch" ? "🥪" : "🍽"} {meals[kind] || `Add ${kind}`}
            </button>
          ))}
        </div>
      )}
    </section>
  );
};

const MONTH_SHOWN = 3;
const monthName = (date: string) => new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.parse(`${date}T12:00:00Z`));
// the 1st of the month `step` months away
const stepMonth = (date: string, step: number) => {
  const next = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + step, 1));
  return next.toISOString().slice(0, 10);
};

const Month = ({
  data,
  date,
  onDate,
  onOpen,
  onEvent,
  onAdd,
}: {
  data: WallResponse;
  date: string;
  onDate: (date: string) => void;
  onOpen: (date: string) => void;
  onEvent: (pick: Picked) => void;
  onAdd: (date: string) => void;
}) => {
  const grid = monthGrid(date);
  const query = useDays(grid.start, grid.count);
  const days: DaysResponse["days"] = query.data?.days ?? Array.from({ length: grid.count }, (_, i) => ({ date: addDays(grid.start, i), events: [] }));
  const colors = new Map(data.calendars.map((calendar) => [calendar.id, calendar.color]));
  const month = date.slice(0, 7);
  const thisMonth = month === data.today.slice(0, 7);
  return (
    <section className="wall-monthview">
      <Nav label={monthName(date)} onStep={(step) => onDate(stepMonth(date, step))} onToday={thisMonth ? undefined : () => onDate(data.today)} />
      <div className="wall-month">
        {days.slice(0, 7).map((day) => (
          <div key={day.date} className="wall-month-name">
            {weekday(day.date)}
          </div>
        ))}
        {days.map((day) => {
          // three lines fit a cell: three events, or two and "+n more"
          const shown = day.events.length > MONTH_SHOWN ? MONTH_SHOWN - 1 : MONTH_SHOWN;
          const extra = day.events.length - shown;
          const classes = ["wall-cell", day.date.slice(0, 7) !== month && "wall-cell-out", day.date === data.today && "wall-today"].filter(Boolean).join(" ");
          return (
            <div key={day.date} className={classes}>
              <div className="wall-cell-head">
                <button type="button" className="wall-cell-day" aria-label={`Open ${weekday(day.date, "long")} ${monthDay(day.date)}`} onClick={() => onOpen(day.date)}>
                  {dayNumber(day.date) === 1 ? monthDay(day.date) : dayNumber(day.date)}
                </button>
                <button type="button" className="wall-day-add" aria-label={`Add an event on ${monthDay(day.date)}`} onClick={() => onAdd(day.date)}>
                  +
                </button>
              </div>
              {day.events.slice(0, shown).map((event, i) => {
                const color = colors.get(event.calendar) ?? "#888888";
                return (
                  <button
                    key={i}
                    type="button"
                    className="wall-month-event"
                    style={event.allDay ? { background: `${color}cc` } : { borderLeftColor: color }}
                    onClick={() => onEvent({ event, date: day.date })}
                  >
                    {!event.allDay && dateIn(event.start, data.timezone) === day.date && <span className="wall-muted">{clockTime(event.start, data.timezone, data.clock)} </span>}
                    {event.who && `${event.who}: `}
                    {event.title}
                  </button>
                );
              })}
              {extra > 0 && (
                <button type="button" className="wall-month-more" onClick={() => onOpen(day.date)}>
                  +{extra} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

const Countdowns = ({ data }: { data: WallResponse }) => {
  const colors = new Map(data.calendars.map((calendar) => [calendar.id, calendar.color]));
  return (
    <section className="wall-panel">
      <h2>Coming up</h2>
      {data.countdowns.length === 0 && <div className="wall-muted">Turn on countdowns for a calendar in Settings to count down to birthdays and trips.</div>}
      <div className="wall-countdowns">
        {data.countdowns.map((countdown) => (
          <div key={`${countdown.calendar}-${countdown.title}`} className="wall-countdown" style={{ borderColor: colors.get(countdown.calendar) ?? "#888888" }}>
            <div className="wall-countdown-days">{countdown.days === 0 ? "Today" : countdown.days === 1 ? "1 day" : `${countdown.days} days`}</div>
            <div className="wall-countdown-title">{countdown.title}</div>
            <div className="wall-muted">
              {weekday(countdown.date)} {monthDay(countdown.date)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

// Between the night hours the wall shows only a dim clock; a tap wakes it for two minutes
const Night = ({ data }: { data: WallResponse }) => {
  const now = useNow();
  const [wokeAt, setWokeAt] = useState(0);
  const night = data.nightFrom && data.nightTo && inWindow(clockIn(now, data.timezone), data.nightFrom, data.nightTo) && now - wokeAt > 120_000;
  if (!night) return null;
  return (
    <button type="button" className="wall-night" aria-label="Wake the wall" onClick={() => setWokeAt(Date.now())}>
      {clockTime(now, data.timezone, data.clock)}
    </button>
  );
};

// Someone left it on Day or Month: back to the week after a few untouched minutes
const IDLE_MS = 5 * 60_000;

export const Wall = () => {
  const wall = useQuery({ queryKey: ["wall"], queryFn: fetchWall, refetchInterval: 60_000, retry: true });
  const [view, setView] = useState<View>("week");
  const [focus, setFocus] = useState("");
  const touched = useRef(Date.now());
  useEffect(() => {
    if (view === "week") return;
    const timer = setInterval(() => {
      if (Date.now() - touched.current > IDLE_MS) setView("week");
    }, 30_000);
    return () => clearInterval(timer);
  }, [view]);
  const [mealPick, setMealPick] = useState<MealPick | null>(null);
  const [eventPick, setEventPick] = useState<Picked | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const data = wall.data;

  if (!data) {
    return <div className="wall wall-message">{wall.error ? `Can't reach the Family Wall app: ${wall.error.message}` : "Loading…"}</div>;
  }
  const broken = data.calendars.filter((calendar) => calendar.error);
  return (
    <div className="wall" onPointerDown={() => (touched.current = Date.now())}>
      <Header
        data={data}
        view={view}
        onView={(next) => {
          setView(next);
          setFocus(data.today);
        }}
      />
      {data.calendars.length === 1 && data.days.every((day) => day.events.length === 0) && <div className="wall-banner">No calendars yet. Add your Google Calendar's secret iCal address in the Family Wall app on your Umbrel.</div>}
      {broken.length > 0 && (
        <div className="wall-banner">
          {broken.map((calendar) => `${calendar.name}: ${calendar.error}`).join(" · ")}
        </div>
      )}
      {view === "day" ? (
        <DayView data={data} date={focus || data.today} onDate={setFocus} onMeal={setMealPick} onEvent={setEventPick} onAdd={(date) => setEditing({ date })} />
      ) : view === "month" ? (
        <Month
          data={data}
          date={focus || data.today}
          onDate={setFocus}
          onOpen={(date) => {
            setFocus(date);
            setView("day");
          }}
          onEvent={setEventPick}
          onAdd={(date) => setEditing({ date })}
        />
      ) : (
        <>
          <Week data={data} onMeal={setMealPick} onEvent={setEventPick} onAdd={(date) => setEditing({ date })} />
          <div className="wall-bottom">
            <Countdowns data={data} />
            <section className="wall-panel">
              <Groceries items={data.groceries} stores={data.stores} large />
            </section>
          </div>
        </>
      )}
      <MealEditor
        pick={mealPick}
        onClose={() => setMealPick(null)}
      />
      <EventDetails
        pick={eventPick}
        data={data}
        onClose={() => setEventPick(null)}
        onEdit={(next) => {
          setEventPick(null);
          setEditing(next);
        }}
      />
      <EventForm editing={editing} data={data} onClose={() => setEditing(null)} />
      <Night data={data} />
    </div>
  );
};
