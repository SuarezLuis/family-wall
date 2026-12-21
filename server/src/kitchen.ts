import { db } from "./db";
import { addDays } from "./time";

export type Grocery = { id: number; name: string; done: boolean };
export type Dinner = { date: string; meal: string };

// Checked items stay a day so a mis-tap can be undone, then drop off
const KEEP_DONE_MS = 24 * 3_600_000;

export const listGroceries = (now = Date.now()): Grocery[] => {
  db.prepare("DELETE FROM groceries WHERE done = 1 AND done_at < ?").run(now - KEEP_DONE_MS);
  const rows = db.prepare("SELECT id, name, done FROM groceries ORDER BY done, added_at, id").all() as Array<{ id: number; name: string; done: number }>;
  return rows.map((row) => ({ id: row.id, name: row.name, done: row.done === 1 }));
};

// Adding something already on the list brings it back instead of listing it twice
export const addGrocery = (name: string, now = Date.now()) => {
  const existing = db.prepare("SELECT id FROM groceries WHERE lower(name) = lower(?)").get(name) as { id: number } | undefined;
  if (existing) {
    db.prepare("UPDATE groceries SET done = 0, done_at = NULL, added_at = ? WHERE id = ?").run(now, existing.id);
    return;
  }
  db.prepare("INSERT INTO groceries (name, added_at) VALUES (?, ?)").run(name, now);
};

export const setGroceryDone = (id: number, done: boolean, now = Date.now()) =>
  db.prepare("UPDATE groceries SET done = ?, done_at = ? WHERE id = ?").run(done ? 1 : 0, done ? now : null, id).changes > 0;

export const removeGrocery = (id: number) => db.prepare("DELETE FROM groceries WHERE id = ?").run(id).changes > 0;

export const clearDoneGroceries = () => db.prepare("DELETE FROM groceries WHERE done = 1").run();

export const listDinners = (from: string, count: number): Dinner[] => {
  const rows = db.prepare("SELECT date, meal FROM dinners WHERE date >= ? AND date < ?").all(from, addDays(from, count)) as Dinner[];
  const meals = new Map(rows.map((row) => [row.date, row.meal]));
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i);
    return { date, meal: meals.get(date) ?? "" };
  });
};

export const setDinner = (date: string, meal: string) => {
  if (meal) db.prepare("INSERT INTO dinners (date, meal) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET meal = excluded.meal").run(date, meal);
  else db.prepare("DELETE FROM dinners WHERE date = ?").run(date);
};
