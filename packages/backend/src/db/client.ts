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

function ensureMigrationsTable(): void {
  if (tableExists("__drizzle_migrations")) {
    return;
  }

  sqlite.exec(
    "create table __drizzle_migrations (id serial primary key, hash text not null, created_at numeric)",
  );
}

/** Runs one journal entry outside Drizzle, for repairs of skipped migrations. */
function applyMigrationEntry(entry: JournalEntry): void {
  applyMigrationStatements(readMigration(entry).sql);
  recordMigration(entry);
}

/** Marks an entry as applied without running it, when its effect is already present. */
function recordMigration(entry: JournalEntry): void {
  const migration = readMigration(entry);
  ensureMigrationsTable();
  sqlite
    .prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)")
    .run(migration.hash, entry.when);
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
    applyMigrationEntry(embeddingsEntry);
  }

  sqlite
    .prepare(
      "update records set hard_limit_minutes = (expected_duration_minutes * 3 + 1) / 2",
    )
    .run();

  recordMigration(hardLimitEntry);
}

/**
 * Databases on the drafts branch applied `0003_abandoned_sasquatch`, which
 * created `session_drafts`. Its timestamp is newer than the upstream
 * `0003_white_vampiro` (`sessions.next_steps`) and `0004_sparkling_outlaw_kid`
 * (`patient_sets`), and the drafts table now lives after both as
 * `0005_session_drafts`. Drizzle only reads the newest applied timestamp, so it
 * would skip the two upstream migrations while the drafts migration would try
 * to create an existing table. Bring such a database onto the merged chain:
 * apply the upstream migrations that are structurally missing and record the
 * drafts migration as applied, since its table already exists with the same
 * shape. Draft rows are preserved. Fresh databases and databases on the merged
 * chain are untouched.
 */
function repairDraftBranchMigration(): void {
  if (!tableExists("session_drafts")) {
    return;
  }

  const entries = readJournal();
  const draftsEntry = entries.find((entry) =>
    readMigration(entry).sql.includes("CREATE TABLE `session_drafts`"),
  );
  const latest = lastMigrationWhen();

  if (!draftsEntry || latest === null || latest >= draftsEntry.when) {
    return;
  }

  const nextStepsEntry = entries.find((entry) => entry.tag === "0003_white_vampiro");
  const patientSetsEntry = entries.find((entry) => entry.tag === "0004_sparkling_outlaw_kid");

  if (nextStepsEntry && !tableHasColumn("sessions", "next_steps")) {
    applyMigrationEntry(nextStepsEntry);
  }

  if (patientSetsEntry && !tableExists("patient_sets")) {
    applyMigrationEntry(patientSetsEntry);
  }

  const draftColumns = [
    "id",
    "record_id",
    "persona_id",
    "patient_name",
    "voice",
    "concerns_attachment",
    "hard_limit_minutes",
    "created_at",
  ];
  const missingColumns = draftColumns.filter(
    (column) => !tableHasColumn("session_drafts", column),
  );

  if (missingColumns.length > 0) {
    throw new Error(
      `session_drafts is missing ${missingColumns.join(", ")}; ` +
        "cannot place it on the merged migration chain",
    );
  }

  recordMigration(draftsEntry);
}

/**
 * Databases on the avatar/mood branch applied `0006_natural_bishop`, which
 * added `sessions.mood`. Its timestamp is older than the upstream
 * `0006_adorable_ironclad` (`session_investigations`, `records.investigations`)
 * and `0007_talented_wither` (`sessions.share_token`), and the mood column now
 * lives after both as `0008_small_slayback`. Drizzle compares only the newest
 * applied timestamp, so on such a database it would apply the two upstream
 * migrations (fine, their effects are missing) and then fail on 0008 with a
 * duplicate column. Bring the database onto the merged chain: apply the
 * upstream migrations whose effects are structurally missing and record the
 * mood migration as applied, since its column already exists. The stale
 * `natural_bishop` row stays behind; it is older than everything else and
 * Drizzle ignores it. A database on upstream's chain gets 0008 normally.
 */
function repairMoodColumnMigration(): void {
  if (!tableExists("sessions") || !tableHasColumn("sessions", "mood")) {
    return;
  }

  const entries = readJournal();
  const moodEntry = entries.find((entry) => readMigration(entry).sql.includes("ADD `mood`"));

  if (!moodEntry) {
    return;
  }

  const latest = lastMigrationWhen();

  if (latest !== null && latest >= moodEntry.when) {
    return;
  }

  const investigationsEntry = entries.find(
    (entry) => entry.tag === "0006_adorable_ironclad",
  );
  const shareEntry = entries.find((entry) => entry.tag === "0007_talented_wither");

  if (investigationsEntry && !tableExists("session_investigations")) {
    applyMigrationEntry(investigationsEntry);
  } else if (
    investigationsEntry &&
    tableExists("records") &&
    !tableHasColumn("records", "investigations")
  ) {
    // The table exists but the column does not: run only its ALTER.
    sqlite.exec("ALTER TABLE `records` ADD `investigations` text DEFAULT '[]' NOT NULL");
    recordMigration(investigationsEntry);
  }

  if (shareEntry && !tableHasColumn("sessions", "share_token")) {
    applyMigrationEntry(shareEntry);
  }

  recordMigration(moodEntry);
}

/** Applied on import so the API and tests always start against a current schema. */
export function runMigrations(): void {
  repairLegacyHardLimitMigration();
  repairDraftBranchMigration();
  repairMoodColumnMigration();
  migrate(db, { migrationsFolder });
}

runMigrations();
