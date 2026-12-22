import { claimDueReminders, eventLabel, type FamilyEvent } from "./family";
import type { Settings } from "./settings";
import { addDays, dateIn } from "./time";

export const sendTelegram = async (token: string, chat: string, text: string) => {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { description?: string };
    throw new Error(`Telegram said: ${body.description ?? `HTTP ${response.status}`}`);
  }
};

export const sendNtfy = async (url: string, text: string) => {
  const response = await fetch(url, { method: "POST", headers: { title: "Family Wall", tags: "alarm_clock" }, body: text, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`ntfy answered HTTP ${response.status}`);
};

// Every channel that's set up: each Telegram chat, and the ntfy topic
export const notify = (settings: Settings, text: string) =>
  Promise.allSettled([
    ...(settings.telegramToken ? settings.telegramChats.map((chat) => sendTelegram(settings.telegramToken, chat, text)) : []),
    ...(settings.ntfyUrl ? [sendNtfy(settings.ntfyUrl, text)] : []),
  ]);

export const reminderText = (event: FamilyEvent, settings: Settings, now = Date.now()) => {
  const zone = settings.timezone;
  const date = event.allDay ? event.start : dateIn(event.start, zone);
  const today = dateIn(now, zone);
  const day =
    date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(Date.parse(`${date}T12:00:00Z`));
  const time = event.allDay ? "" : ` at ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: settings.clock === "12" ? "h12" : "h23", timeZone: zone }).format(event.start)}`;
  return `⏰ ${day}${time}: ${eventLabel(event)}${event.location ? ` (${event.location})` : ""}${event.notes ? `\n${event.notes}` : ""}`;
};

const sendDue = async (settings: Settings, log: (message: string) => void) => {
  for (const event of claimDueReminders(settings.timezone)) {
    const sent = await notify(settings, reminderText(event, settings));
    for (const result of sent) if (result.status === "rejected") log(`Reminder for "${event.title}" wasn't sent: ${result.reason}`);
  }
};

export const startReminders = (load: () => Settings, log: (message: string) => void) => {
  setInterval(() => void sendDue(load(), log).catch((error: unknown) => log(`Reminders: ${error}`)), 60_000).unref();
};
