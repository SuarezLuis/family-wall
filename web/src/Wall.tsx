import type { MealKind } from "@family-wall/server/kitchen";
import type { WallResponse } from "@family-wall/server/index";
import { Button, Group, Modal, TextInput } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fetchWall, setMeal } from "./api";
import { clockTime, dayNumber, eventTime, monthDay, weekday } from "./format";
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

const Header = ({ data }: { data: WallResponse }) => {
  const now = useNow();
  const weather = data.weather;
  const current = weather ? weatherIcon(weather.code, weather.isDay) : null;
  const today = weather?.days[0];
  return (
    <header className="wall-header">
      <div>
        <div className="wall-clock">{clockTime(now, data.timezone, data.clock)}</div>
        <div className="wall-date">
          {weekday(data.today, "long")}, {monthDay(data.today)}
        </div>
      </div>
      <div className="wall-title">{data.title}</div>
      {weather && current && (
        <div className="wall-weather">
          <span className="wall-weather-icon" title={current.label}>
            {current.icon}
          </span>
          <div>
            <div className="wall-weather-temp">{Math.round(weather.temperature)}°</div>
            {today && (
              <div className="wall-muted">
                {current.label} · H {Math.round(today.high)}° L {Math.round(today.low)}°
              </div>
            )}
          </div>
        </div>
      )}
      {!weather && data.weatherError && <div className="wall-muted">Weather: {data.weatherError}</div>}
    </header>
  );
};

type MealPick = { kind: MealKind; date: string };
const MEAL_LABEL = { lunch: "Lunch", dinner: "Dinner" };

const MealEditor = ({ pick, meal, onClose }: { pick: MealPick | null; meal: string; onClose: () => void }) => {
  const [value, setValue] = useState(meal);
  const queryClient = useQueryClient();
  useEffect(() => setValue(meal), [meal, pick]);
  const save = async (next: string) => {
    if (pick) await setMeal(pick.kind, pick.date, next);
    await queryClient.invalidateQueries({ queryKey: ["wall"] });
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

const EventDetails = ({ pick, data, onClose }: { pick: Picked | null; data: WallResponse; onClose: () => void }) => {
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
          {calendar && <div className="wall-muted">{calendar.name}</div>}
        </div>
      )}
    </Modal>
  );
};

const Week = ({ data, onMeal, onEvent }: { data: WallResponse; onMeal: (pick: MealPick) => void; onEvent: (pick: Picked) => void }) => {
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
                  <button key={kind} type="button" className={meal ? "wall-meal" : "wall-meal wall-meal-empty"} onClick={() => onMeal({ kind, date: day.date })}>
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

export const Wall = () => {
  const wall = useQuery({ queryKey: ["wall"], queryFn: fetchWall, refetchInterval: 60_000, retry: true });
  const [mealPick, setMealPick] = useState<MealPick | null>(null);
  const [eventPick, setEventPick] = useState<Picked | null>(null);
  const data = wall.data;

  if (!data) {
    return <div className="wall wall-message">{wall.error ? `Can't reach the Family Wall app: ${wall.error.message}` : "Loading…"}</div>;
  }
  const broken = data.calendars.filter((calendar) => calendar.error);
  return (
    <div className="wall">
      <Header data={data} />
      {data.calendars.length === 1 && data.days.every((day) => day.events.length === 0) && <div className="wall-banner">No calendars yet. Add your Google Calendar's secret iCal address in the Family Wall app on your Umbrel.</div>}
      {broken.length > 0 && (
        <div className="wall-banner">
          {broken.map((calendar) => `${calendar.name}: ${calendar.error}`).join(" · ")}
        </div>
      )}
      <Week data={data} onMeal={setMealPick} onEvent={setEventPick} />
      <div className="wall-bottom">
        <Countdowns data={data} />
        <section className="wall-panel">
          <Groceries items={data.groceries} stores={data.stores} large />
        </section>
      </div>
      <MealEditor
        pick={mealPick}
        meal={(mealPick?.kind === "lunch" ? data.lunches : data.dinners).find((meal) => meal.date === mealPick?.date)?.meal ?? ""}
        onClose={() => setMealPick(null)}
      />
      <EventDetails pick={eventPick} data={data} onClose={() => setEventPick(null)} />
    </div>
  );
};
