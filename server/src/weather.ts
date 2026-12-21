import { z } from "zod";
import type { Settings } from "./settings";

const places = z.object({
  results: z.array(z.object({ name: z.string(), admin1: z.string().optional(), country_code: z.string(), latitude: z.number(), longitude: z.number() })).optional(),
});
const forecast = z.object({
  current: z.object({ temperature_2m: z.number(), weather_code: z.number(), is_day: z.number() }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number()),
    temperature_2m_max: z.array(z.number()),
    temperature_2m_min: z.array(z.number()),
    precipitation_probability_max: z.array(z.number().nullable()),
  }),
});

export type Weather = {
  temperature: number;
  code: number;
  isDay: boolean;
  days: Array<{ date: string; code: number; high: number; low: number; rain: number | null }>;
};

const getJson = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`answered HTTP ${response.status}`);
  return response.json();
};

// A town or zip code to coordinates, with the name it matched so Settings shows what was found
export const geocode = async (place: string) => {
  const found = places.parse(await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1`)).results?.[0];
  if (!found) throw new Error(`Couldn't find "${place}"; try a town name or zip code`);
  return { place: [found.name, found.admin1, found.country_code].filter(Boolean).join(", "), latitude: found.latitude, longitude: found.longitude };
};

const CACHE_MS = 15 * 60_000;
let cached: { key: string; at: number; weather: Weather } | null = null;

export const readWeather = async ({ latitude, longitude, unit, timezone }: Settings): Promise<Weather | null> => {
  if (latitude === null || longitude === null) return null;
  const key = [latitude, longitude, unit, timezone].join();
  if (cached?.key === key && Date.now() - cached.at < CACHE_MS) return cached.weather;
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,weather_code,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone,
    forecast_days: "7",
    temperature_unit: unit === "F" ? "fahrenheit" : "celsius",
  });
  const { current, daily } = forecast.parse(await getJson(`https://api.open-meteo.com/v1/forecast?${params}`));
  const weather: Weather = {
    temperature: current.temperature_2m,
    code: current.weather_code,
    isDay: current.is_day === 1,
    days: daily.time.map((date, i) => ({
      date,
      code: daily.weather_code[i] ?? 0,
      high: daily.temperature_2m_max[i] ?? 0,
      low: daily.temperature_2m_min[i] ?? 0,
      rain: daily.precipitation_probability_max[i] ?? null,
    })),
  };
  cached = { key, at: Date.now(), weather };
  return weather;
};
