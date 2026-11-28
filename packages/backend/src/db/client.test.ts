import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

type SqliteDatabase = InstanceType<typeof Database>;

const backendRoot = fileURLToPath(new URL("../..", import.meta.url));
const migrationsFolder = join(backendRoot, "drizzle");

interface JournalEntry {
  tag: string;
  when: number;
}

const journalEntries = (
  JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")) as {
    entries: JournalEntry[];
  }
).entries;

/** Timestamp the pre-merge drafts branch recorded for its `0003_abandoned_sasquatch`. */
const draftsBranchWhen = 1795872437024;

/** Timestamp the avatar/mood branch recorded for its `0006_natural_bishop`. */
const moodBranchWhen = 1795879944800;

/** The column that migration added, now `0008_small_slayback`. */
const moodBranchSql = "ALTER TABLE `sessions` ADD `mood` text;";

/** The table the pre-merge drafts migration created, now `0005_session_drafts`. */
const draftsBranchSql = `CREATE TABLE \`session_drafts\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`record_id\` text NOT NULL,
	\`persona_id\` text NOT NULL,
	\`patient_name\` text NOT NULL,
	\`voice\` text NOT NULL,
	\`concerns_attachment\` text NOT NULL,
	\`hard_limit_minutes\` integer NOT NULL,
	\`created_at\` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (\`record_id\`) REFERENCES \`records\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`persona_id\`) REFERENCES \`personas\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`session_drafts_created_at_index\` ON \`session_drafts\` (\`created_at\`);`;

const temporaryDirectories: string[] = [];

function databasePath(): string {
  const directory = mkdtempSync(join(tmpdir(), "colloquium-migrations-"));
  temporaryDirectories.push(directory);
  return join(directory, "app.db");
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function recordMigration(db: SqliteDatabase, sql: string, when: number): void {
  db.prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)").run(
    createHash("sha256").update(sql).digest("hex"),
    when,
  );
}

function execStatements(db: SqliteDatabase, sql: string): void {
  for (const statement of sql.split("--> statement-breakpoint")) {
    if (statement.trim()) {
      db.exec(statement);
    }
  }
}

function applyMigrations(db: SqliteDatabase, tags: string[]): void {
  db.exec(
    "create table __drizzle_migrations (id serial primary key, hash text not null, created_at numeric)",
  );

  for (const tag of tags) {
    const entry = journalEntries.find((candidate) => candidate.tag === tag);

    if (!entry) {
      throw new Error(`Unknown migration ${tag}`);
    }

    const sql = readFileSync(join(migrationsFolder, `${tag}.sql`), "utf8");
    execStatements(db, sql);
    recordMigration(db, sql, entry.when);
  }
}

/** Imports the real client, which migrates the database at DATABASE_URL on load. */
function startApplication(path: string): void {
  execFileSync(process.execPath, ["--import", "tsx", "src/db/client.ts"], {
    cwd: backendRoot,
    env: { ...process.env, DATABASE_URL: path },
  });
}

function tableNames(db: SqliteDatabase): string[] {
  return (
    db.prepare("select name from sqlite_master where type = 'table'").all() as {
      name: string;
    }[]
  ).map((table) => table.name);
}

function columnNames(db: SqliteDatabase, table: string): string[] {
  return (db.prepare(`pragma table_info(${table})`).all() as { name: string }[]).map(
    (column) => column.name,
  );
}

function migrationTimestamps(db: SqliteDatabase): number[] {
  return (
    db.prepare("select created_at from __drizzle_migrations").all() as {
      created_at: number;
    }[]
  ).map((row) => row.created_at);
}

function draftsBranchDatabase(): string {
  const path = databasePath();
  const db = new Database(path);
  applyMigrations(
    db,
    journalEntries.slice(0, 3).map((entry) => entry.tag),
  );
  execStatements(db, draftsBranchSql);
  recordMigration(db, draftsBranchSql, draftsBranchWhen);
  db.pragma("foreign_keys = OFF");
  db.prepare(
    "insert into session_drafts (id, record_id, persona_id, patient_name, voice, concerns_attachment, hard_limit_minutes) values (?, ?, ?, ?, ?, ?, ?)",
  ).run("draft-1", "record-1", "persona-1", "Anna Weber", "marin", "no attachment", 18);
  db.close();
  return path;
}

function insertSession(db: SqliteDatabase, mood?: string): void {
  const columns =
    "id, record_id, persona_id, patient_name, voice, concerns_attachment, mode, started_at, hard_limit_minutes";
  const values = [
    "session-1",
    "record-1",
    "persona-1",
    "Anna Weber",
    "marin",
    "no attachment",
    "text",
    1_795_000_000_000,
    18,
  ];

  if (mood === undefined) {
    db.prepare(`insert into sessions (${columns}) values (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      ...values,
    );
    return;
  }

  db.prepare(`insert into sessions (${columns}, mood) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    ...values,
    mood,
  );
}

/** A database that applied `0000` to `0005` plus the old mood-branch migration. */
function moodBranchDatabase(): string {
  const path = databasePath();
  const db = new Database(path);
  applyMigrations(
    db,
    journalEntries.slice(0, 6).map((entry) => entry.tag),
  );
  execStatements(db, moodBranchSql);
  recordMigration(db, moodBranchSql, moodBranchWhen);
  db.pragma("foreign_keys = OFF");
  insertSession(db, "worried");
  db.close();
  return path;
}

describe("database startup migrations", () => {
  it("applies the whole chain to a fresh database", () => {
    const path = databasePath();
    startApplication(path);
    const db = new Database(path, { readonly: true });

    expect(tableNames(db)).toEqual(
      expect.arrayContaining(["patient_sets", "session_drafts"]),
    );
    expect(columnNames(db, "sessions")).toContain("next_steps");
    expect(columnNames(db, "sessions")).toContain("mood");
    expect(columnNames(db, "sessions")).toContain("share_token");
    expect(columnNames(db, "records")).toContain("investigations");
    expect(migrationTimestamps(db)).toHaveLength(journalEntries.length);
    expect(Math.max(...migrationTimestamps(db))).toBe(
      journalEntries.at(-1)?.when as number,
    );

    db.close();
  });

  it("adds the drafts table to a database on the upstream chain", () => {
    const path = databasePath();
    const fixture = new Database(path);
    applyMigrations(
      fixture,
      journalEntries.slice(0, 5).map((entry) => entry.tag),
    );
    fixture
      .prepare("insert into patient_sets (id, name, filter) values (?, ?, ?)")
      .run("set-1", "Chest pain", "{}");
    fixture.close();

    startApplication(path);
    const db = new Database(path, { readonly: true });

    expect(tableNames(db)).toContain("session_drafts");
    expect(columnNames(db, "sessions")).toContain("next_steps");
    expect(db.prepare("select name from patient_sets").all()).toEqual([
      { name: "Chest pain" },
    ]);
    expect(migrationTimestamps(db)).toHaveLength(journalEntries.length);

    db.close();
  });

  it("places a drafts-branch database on the merged chain without losing data", () => {
    const path = draftsBranchDatabase();

    startApplication(path);

    const db = new Database(path, { readonly: true });
    expect(columnNames(db, "sessions")).toContain("next_steps");
    expect(tableNames(db)).toContain("patient_sets");
    expect(columnNames(db, "session_drafts")).toEqual(
      expect.arrayContaining([
        "id",
        "record_id",
        "persona_id",
        "patient_name",
        "voice",
        "concerns_attachment",
        "hard_limit_minutes",
        "created_at",
      ]),
    );
    expect(db.prepare("select patient_name from session_drafts").all()).toEqual([
      { patient_name: "Anna Weber" },
    ]);

    const timestamps = migrationTimestamps(db);
    expect(timestamps).toEqual(
      expect.arrayContaining([
        ...journalEntries.slice(3).map((entry) => entry.when),
        draftsBranchWhen,
      ]),
    );
    expect(Math.max(...timestamps)).toBe(journalEntries.at(-1)?.when as number);
    db.close();

    // The repair runs on every startup, so it must stay a no-op afterwards.
    startApplication(path);
    const repaired = new Database(path, { readonly: true });
    expect(migrationTimestamps(repaired)).toHaveLength(timestamps.length);
    repaired.close();
  });

  it("extends the old mood-branch database to the merged chain without losing data", () => {
    const path = moodBranchDatabase();

    startApplication(path);

    const db = new Database(path, { readonly: true });
    // The mood column was already there; the upstream migrations still apply.
    expect(columnNames(db, "sessions")).toContain("mood");
    expect(columnNames(db, "sessions")).toContain("share_token");
    expect(tableNames(db)).toContain("session_investigations");
    expect(columnNames(db, "records")).toContain("investigations");
    expect(db.prepare("select mood from sessions").all()).toEqual([{ mood: "worried" }]);

    const timestamps = migrationTimestamps(db);
    // The stale natural_bishop row stays behind; every current migration is recorded.
    expect(timestamps).toEqual(
      expect.arrayContaining([
        ...journalEntries.map((entry) => entry.when),
        moodBranchWhen,
      ]),
    );
    expect(Math.max(...timestamps)).toBe(journalEntries.at(-1)?.when as number);
    db.close();

    // The repair runs on every startup, so it must stay a no-op afterwards.
    startApplication(path);
    const repaired = new Database(path, { readonly: true });
    expect(migrationTimestamps(repaired)).toHaveLength(timestamps.length);
    expect(repaired.prepare("select mood from sessions").all()).toEqual([{ mood: "worried" }]);
    repaired.close();
  });

  it("adds the mood column to a database on upstream's chain", () => {
    const path = databasePath();
    const fixture = new Database(path);
    applyMigrations(
      fixture,
      journalEntries.slice(0, 7).map((entry) => entry.tag),
    );
    fixture.pragma("foreign_keys = OFF");
    insertSession(fixture);
    fixture.close();

    startApplication(path);
    const db = new Database(path, { readonly: true });

    expect(columnNames(db, "sessions")).toContain("mood");
    expect(db.prepare("select patient_name, mood from sessions").all()).toEqual([
      { patient_name: "Anna Weber", mood: null },
    ]);
    expect(migrationTimestamps(db)).toHaveLength(journalEntries.length);

    db.close();
  });
});
