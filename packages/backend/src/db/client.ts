import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const defaultDatabasePath = fileURLToPath(new URL("../../data/app.db", import.meta.url));
const databasePath = process.env.DATABASE_URL ?? defaultDatabasePath;

if (databasePath !== ":memory:") {
  mkdirSync(dirname(databasePath), { recursive: true });
}

const sqlite = new Database(databasePath);
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite);

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Applied on import so the API and tests always start against a current schema. */
export function runMigrations(): void {
  migrate(db, { migrationsFolder });
}

runMigrations();
