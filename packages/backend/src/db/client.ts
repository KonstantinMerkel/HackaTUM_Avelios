import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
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

interface JournalEntry {
  when: number;
  tag: string;
}

function readJournal(): JournalEntry[] {
  const journal = JSON.parse(
    readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8"),
  ) as { entries: JournalEntry[] };
  return journal.entries;
}

function tableExists(name: string): boolean {
  const row = sqlite
    .prepare("select name from sqlite_master where type = 'table' and name = ?")
    .get(name);
  return row !== undefined;
}

function tableHasColumn(table: string, column: string): boolean {
  const columns = sqlite.prepare(`pragma table_info(${table})`).all() as { name: string }[];
  return columns.some((entry) => entry.name === column);
}

function lastMigrationWhen(): number | null {
  if (!tableExists("__drizzle_migrations")) {
    return null;
  }

  const row = sqlite
    .prepare("select max(created_at) as latest from __drizzle_migrations")
    .get() as { latest: number | null };
  return row.latest;
}

function readMigration(entry: JournalEntry): { sql: string; hash: string } {
  const sql = readFileSync(`${migrationsFolder}/${entry.tag}.sql`, "utf8");
  return {
    sql,
    hash: createHash("sha256").update(sql).digest("hex"),
  };
}

function applyMigrationStatements(sql: string): void {
  for (const statement of sql.split("--> statement-breakpoint")) {
    const trimmed = statement.trim();

    if (trimmed) {
      sqlite.exec(trimmed);
    }
  }
}

/**
 * Databases created before the migration renumbering applied `hard_limit_minutes`
 * as migration 0001 (slow_barracuda). Its recorded timestamp is newer than the
 * upstream embeddings migration, so Drizzle would skip the embeddings table and
 * then fail on a duplicate column. Repair that legacy shape once: create the
 * embeddings table, backfill the hard limit and record the pending migrations.
 * Fresh databases and databases already on the renumbered chain are untouched.
 */
function repairLegacyHardLimitMigration(): void {
  if (!tableExists("records") || !tableHasColumn("records", "hard_limit_minutes")) {
    return;
  }

  const entries = readJournal();
  const embeddingsEntry = entries.find((entry) => entry.tag === "0001_robust_saracen");
  const hardLimitEntry = entries.find((entry) => entry.tag === "0002_supreme_swordsman");

  if (!embeddingsEntry || !hardLimitEntry) {
    return;
  }

  const latest = lastMigrationWhen();

  if (latest !== null && latest >= hardLimitEntry.when) {
    return;
  }

  if (!tableExists("embeddings")) {
    const migration = readMigration(embeddingsEntry);
    applyMigrationStatements(migration.sql);

    if (!tableExists("__drizzle_migrations")) {
      sqlite.exec(
        "create table __drizzle_migrations (id serial primary key, hash text not null, created_at numeric)",
      );
    }

    sqlite
      .prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)")
      .run(migration.hash, embeddingsEntry.when);
  }

  sqlite
    .prepare(
      "update records set hard_limit_minutes = (expected_duration_minutes * 3 + 1) / 2",
    )
    .run();

  const migration = readMigration(hardLimitEntry);
  sqlite
    .prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)")
    .run(migration.hash, hardLimitEntry.when);
}

/** Applied on import so the API and tests always start against a current schema. */
export function runMigrations(): void {
  repairLegacyHardLimitMigration();
  migrate(db, { migrationsFolder });
}

runMigrations();
