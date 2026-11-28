import type {
  ChecklistItem,
  Complexity,
  Feedback,
  PatientSetFilter,
  RecordInvestigation,
  SchedulerState,
  Sex,
} from "@app/shared";
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = integer("created_at")
  .notNull()
  .default(sql`(unixepoch() * 1000)`);

export const records = sqliteTable("records", {
  id: text("id").primaryKey(),
  /** SHA-256 of the normalised content, used for import deduplication. */
  contentHash: text("content_hash").notNull().unique(),
  source: text("source").notNull(),
  age: integer("age").notNull(),
  sex: text("sex", { enum: ["male", "female", "diverse"] }).$type<Sex>().notNull(),
  chiefComplaint: text("chief_complaint").notNull(),
  historyOfPresentIllness: text("history_of_present_illness").notNull(),
  preExistingConditions: text("pre_existing_conditions", { mode: "json" })
    .$type<string[]>()
    .notNull(),
  medication: text("medication", { mode: "json" }).$type<string[]>().notNull(),
  allergies: text("allergies", { mode: "json" }).$type<string[]>().notNull(),
  familyHistory: text("family_history", { mode: "json" }).$type<string[]>().notNull(),
  socialHistory: text("social_history", { mode: "json" }).$type<string[]>().notNull(),
  diagnosis: text("diagnosis").notNull(),
  topics: text("topics", { mode: "json" }).$type<string[]>().notNull(),
  complexity: text("complexity", { enum: ["low", "medium", "high"] }).$type<Complexity>().notNull(),
  expectedDurationMinutes: integer("expected_duration_minutes").notNull(),
  hardLimitMinutes: integer("hard_limit_minutes").notNull(),
  briefing: text("briefing").notNull(),
  checklist: text("checklist", { mode: "json" }).$type<ChecklistItem[]>().notNull(),
  /** Significant and essential tests of the case; other tests return fillers. */
  investigations: text("investigations", { mode: "json" })
    .$type<RecordInvestigation[]>()
    .notNull()
    .default(sql`'[]'`),
  createdAt,
});

export const personas = sqliteTable("personas", {
  id: text("id").primaryKey(),
  /** SHA-256 of the normalised content, used for import deduplication. */
  contentHash: text("content_hash").notNull().unique(),
  personalityTraits: text("personality_traits", { mode: "json" }).$type<string[]>().notNull(),
  baselineEmotion: text("baseline_emotion").notNull(),
  talkativeness: text("talkativeness", { enum: ["low", "medium", "high"] }).notNull(),
  healthLiteracy: text("health_literacy", { enum: ["low", "medium", "high"] }).notNull(),
  speechStyle: text("speech_style").notNull(),
  concerns: text("concerns", { mode: "json" }).$type<string[]>().notNull(),
  createdAt,
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    recordId: text("record_id")
      .notNull()
      .references(() => records.id),
    personaId: text("persona_id")
      .notNull()
      .references(() => personas.id),
    patientName: text("patient_name").notNull(),
    voice: text("voice").notNull(),
    concernsAttachment: text("concerns_attachment").notNull(),
    mode: text("mode", { enum: ["text", "voice"] }).notNull(),
    status: text("status", { enum: ["active", "ended"] }).notNull().default("active"),
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at"),
    hardLimitMinutes: integer("hard_limit_minutes").notNull(),
    suspectedDiagnosis: text("suspected_diagnosis"),
    /** Free-text investigations or management the student would do next. */
    nextSteps: text("next_steps"),
    endReason: text("end_reason", { enum: ["student", "time_limit"] }),
    /** Last mood from the decision model; null means use the persona baseline. */
    mood: text("mood", {
      enum: ["neutral", "worried", "scared", "inPain", "relieved", "angry"],
    }),
    /** Unguessable read token, minted on the first share of a finished session. */
    shareToken: text("share_token").unique(),
    createdAt,
  },
  (table) => [
    // There is one local student, so a record/persona pair may only be played once.
    uniqueIndex("sessions_record_persona_unique").on(table.recordId, table.personaId),
  ],
);

/**
 * A case chosen but not started yet. Drafts duplicate the per-session details
 * so the briefing shown before Begin equals the session that is created, and
 * they do not reserve the record/persona pair.
 */
export const sessionDrafts = sqliteTable(
  "session_drafts",
  {
    id: text("id").primaryKey(),
    recordId: text("record_id")
      .notNull()
      .references(() => records.id),
    personaId: text("persona_id")
      .notNull()
      .references(() => personas.id),
    patientName: text("patient_name").notNull(),
    voice: text("voice").notNull(),
    concernsAttachment: text("concerns_attachment").notNull(),
    hardLimitMinutes: integer("hard_limit_minutes").notNull(),
    createdAt,
  },
  (table) => [index("session_drafts_created_at_index").on(table.createdAt)],
);

export const utterances = sqliteTable(
  "utterances",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    speaker: text("speaker", { enum: ["student", "patient"] }).notNull(),
    text: text("text").notNull(),
    /** Milliseconds relative to sessions.startedAt. */
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    createdAt,
  },
  (table) => [index("utterances_session_id_index").on(table.sessionId)],
);

/**
 * Tests ordered during a session. The result is frozen at order time, so a
 * later record change does not rewrite what the student saw. `orderedAtMs` is
 * relative to sessions.startedAt; `costMinutes` feeds the session clock.
 */
export const sessionInvestigations = sqliteTable(
  "session_investigations",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    testId: text("test_id").notNull(),
    result: text("result").notNull(),
    costMinutes: integer("cost_minutes").notNull(),
    orderedAtMs: integer("ordered_at_ms").notNull(),
    createdAt,
  },
  (table) => [
    uniqueIndex("session_investigations_session_test_unique").on(table.sessionId, table.testId),
  ],
);

export const feedback = sqliteTable("feedback", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.id),
  payload: text("payload", { mode: "json" }).$type<Feedback>().notNull(),
  createdAt,
});

export const studentProfile = sqliteTable("student_profile", {
  /** Always "local" until user accounts exist. */
  id: text("id").primaryKey(),
  schedulerState: text("scheduler_state", { mode: "json" }).$type<SchedulerState>().notNull(),
  createdAt,
  updatedAt: integer("updated_at")
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

/**
 * Named, saved case filters. A set stores only the filter, never a frozen list
 * of record ids, so imported records join matching sets automatically. Sets have
 * no owner: there are no accounts, and every set is usable by anyone.
 */
export const patientSets = sqliteTable("patient_sets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  filter: text("filter", { mode: "json" }).$type<PatientSetFilter>().notNull(),
  createdAt,
});

/**
 * Semantic vectors for records and personas, used by the scheduler's latent
 * case selection. Rows are keyed by entity kind and id; `textHash` covers the
 * model name and embedded text, so a changed record or model is re-embedded.
 * `mapX`/`mapY` hold the 2D case-map projection (records only).
 */
export const embeddings = sqliteTable(
  "embeddings",
  {
    kind: text("kind", { enum: ["record", "persona"] }).notNull(),
    entityId: text("entity_id").notNull(),
    model: text("model").notNull(),
    textHash: text("text_hash").notNull(),
    vector: text("vector", { mode: "json" }).$type<number[]>().notNull(),
    mapX: real("map_x"),
    mapY: real("map_y"),
    createdAt,
  },
  (table) => [primaryKey({ columns: [table.kind, table.entityId] })],
);
