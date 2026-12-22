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
  CREATE TABLE IF NOT EXISTS lunches (
    date TEXT PRIMARY KEY,
    meal TEXT NOT NULL
  );
`);

// Added in 0.2.0: which store an item is for ("" = any store)
const groceryColumns = db.prepare("PRAGMA table_info(groceries)").all() as Array<{ name: string }>;
if (!groceryColumns.some((column) => column.name === "store")) db.exec("ALTER TABLE groceries ADD COLUMN store TEXT NOT NULL DEFAULT ''");
