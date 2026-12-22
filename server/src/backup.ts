import { z } from "zod";
import { db } from "./db";
import { loadSettings, saveSettings, settingsSchema } from "./settings";

const TABLES = ["events", "groceries", "lunches", "dinners"] as const;
const rows = z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])));

export const backupSchema = z.object({
  app: z.literal("family-wall"),
  version: z.literal(1),
  settings: settingsSchema,
  tables: z.object({ events: rows, groceries: rows, lunches: rows, dinners: rows }),
});
export type Backup = z.infer<typeof backupSchema>;

export const exportAll = (): Backup => ({
  app: "family-wall",
  version: 1,
  settings: loadSettings(),
  tables: Object.fromEntries(TABLES.map((table) => [table, db.prepare(`SELECT * FROM ${table}`).all()])) as Backup["tables"],
});

// Replaces everything, or nothing if any row fails. Columns a newer or older version doesn't have are skipped
export const restoreAll = (backup: Backup) => {
  db.exec("BEGIN");
  try {
    for (const table of TABLES) {
      const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name));
      db.exec(`DELETE FROM ${table}`);
      for (const row of backup.tables[table]) {
        const keys = Object.keys(row).filter((key) => columns.has(key));
        db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...keys.map((key) => row[key] ?? null));
      }
    }
    saveSettings(backup.settings);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
};
