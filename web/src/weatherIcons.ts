// Open-Meteo WMO weather codes to an icon and a word or two
export const weatherIcon = (code: number, isDay = true): { icon: string; label: string } => {
  if (code === 0) return { icon: isDay ? "☀️" : "🌙", label: "Clear" };
  if (code <= 2) return { icon: isDay ? "🌤️" : "🌙", label: "Partly cloudy" };
  if (code === 3) return { icon: "☁️", label: "Cloudy" };
  if (code <= 48) return { icon: "🌫️", label: "Fog" };
  if (code <= 57) return { icon: "🌦️", label: "Drizzle" };
  if (code <= 67) return { icon: "🌧️", label: "Rain" };
  if (code <= 77) return { icon: "❄️", label: "Snow" };
  if (code <= 82) return { icon: "🌧️", label: "Showers" };
  if (code <= 86) return { icon: "🌨️", label: "Snow showers" };
  return { icon: "⛈️", label: "Thunderstorm" };
};
