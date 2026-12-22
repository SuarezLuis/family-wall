import { DatabaseSync } from "node:sqlite";

export const db = new DatabaseSync(process.env.DATABASE_PATH ?? "family-wall.db");

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS groceries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    done_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS dinners (
    date TEXT PRIMARY KEY,
    meal TEXT NOT NULL
  );
  -- The family calendar: start_at and end_at are dates (end exclusive) for all-day events, epoch ms for timed ones
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    all_day INTEGER NOT NULL,
    start_at NOT NULL,
    end_at NOT NULL,
    remind INTEGER,
    reminded_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS lunches (
    date TEXT PRIMARY KEY,
    meal TEXT NOT NULL
  );
`);

// Added in 0.2.0: which store an item is for ("" = any store)
const groceryColumns = db.prepare("PRAGMA table_info(groceries)").all() as Array<{ name: string }>;
if (!groceryColumns.some((column) => column.name === "store")) db.exec("ALTER TABLE groceries ADD COLUMN store TEXT NOT NULL DEFAULT ''");

// Added in 0.4.0: whose event it is, and notes
const eventColumns = (db.prepare("PRAGMA table_info(events)").all() as Array<{ name: string }>).map((column) => column.name);
for (const column of ["who", "notes"]) if (!eventColumns.includes(column)) db.exec(`ALTER TABLE events ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
// Added in 0.4.0: repeating events, and which occurrence was last reminded (its start, as text)
if (!eventColumns.includes("repeats")) {
  db.exec(`ALTER TABLE events ADD COLUMN repeats TEXT;
    ALTER TABLE events ADD COLUMN repeat_every INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE events ADD COLUMN repeat_until TEXT;
    ALTER TABLE events ADD COLUMN reminded_for TEXT;
    UPDATE events SET reminded_for = start_at WHERE reminded_at IS NOT NULL;`);
}
