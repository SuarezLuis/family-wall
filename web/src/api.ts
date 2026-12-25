import type { DaysResponse, WallResponse } from "@family-wall/server/index";
import type { EventInput, FamilyEvent } from "@family-wall/server/family";
import type { Grocery, MealKind } from "@family-wall/server/kitchen";
import type { Settings } from "@family-wall/server/settings";

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const hasError = typeof body === "object" && body !== null && "error" in body;
    throw new Error(hasError ? String(body.error) : `The app answered HTTP ${response.status}`);
  }
  return body as T;
};

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: body === undefined ? {} : { "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const fetchWall = () => request<WallResponse>("/api/wall");
export const fetchDays = (from: string, count: number) => request<DaysResponse>(`/api/wall/days?from=${from}&count=${count}`);
export const fetchSettings = () => request<Settings>("/api/settings");
export const testNotify = (settings: Settings) => request<{ sent: number }>("/api/notify-test", json("POST", settings));
export const saveSettings = (settings: Settings) => request<Settings>("/api/settings", json("PUT", settings));

export const addGrocery = (name: string, store: string) => request<Grocery[]>("/api/wall/groceries", json("POST", { name, store }));
export const setGroceryDone = (id: number, done: boolean) => request<Grocery[]>(`/api/wall/groceries/${id}`, json("PATCH", { done }));
export const removeGrocery = (id: number) => request<Grocery[]>(`/api/wall/groceries/${id}`, json("DELETE"));
export const clearDoneGroceries = () => request<Grocery[]>("/api/wall/groceries/clear", json("POST"));
export const setMeal = (kind: MealKind, date: string, meal: string) => request<{ ok: true }>(`/api/wall/${kind === "lunch" ? "lunches" : "dinners"}/${date}`, json("PUT", { meal }));

export const addEvent = (event: EventInput) => request<FamilyEvent>("/api/wall/events", json("POST", event));
export const updateEvent = (id: number, changes: Record<string, unknown>) => request<FamilyEvent>(`/api/wall/events/${id}`, json("PATCH", changes));
export const deleteEvent = (id: number) => request<{ ok: true }>(`/api/wall/events/${id}`, json("DELETE"));
export const restoreBackup = (backup: unknown) => request<{ ok: true }>("/api/restore", json("POST", backup));
