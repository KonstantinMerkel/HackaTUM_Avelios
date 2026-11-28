import {
  CHECKLIST_CATEGORIES,
  ORGAN_SYSTEMS,
  PatientSetFilterSchema,
  PATIENT_SET_BUNDLE_KIND,
  PATIENT_SET_BUNDLE_VERSION,
  type Complexity,
  type CreatePatientSetRequest,
  type ImportPatientSetResult,
  type ImportPatientSetsResult,
  type PatientSet,
  type PatientSetBundle,
  type PatientSetFacets,
  type PatientSetFilter,
  type PatientSetPreview,
  type PatientSetWithCount,
  systemsForTopics,
} from "@app/shared";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { patientSets, records } from "../db/schema.js";
import { matchesFilter } from "./match.js";

const PREVIEW_SAMPLE_LIMIT = 5;
const COMPLEXITY_ORDER: Complexity[] = ["low", "medium", "high"];

/** The record columns a filter needs. Diagnosis is never selected. */
function selectFilterableRecords() {
  return db
    .select({
      id: records.id,
      chiefComplaint: records.chiefComplaint,
      topics: records.topics,
      complexity: records.complexity,
      checklist: records.checklist,
    })
    .from(records)
    .all();
}

/**
 * Stored filters are parsed on read so rows saved before a facet existed get
 * its default (an empty facet) instead of an undefined field.
 */
function toPatientSet(row: typeof patientSets.$inferSelect): PatientSet {
  return {
    id: row.id,
    name: row.name,
    filter: PatientSetFilterSchema.parse(row.filter),
    createdAt: row.createdAt,
    ...(row.description === null ? {} : { description: row.description }),
  };
}

export function createPatientSet(input: CreatePatientSetRequest): PatientSet {
  const row = {
    id: randomUUID(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    filter: PatientSetFilterSchema.parse(input.filter),
  };

  db.insert(patientSets).values(row).run();

  const stored = db.select().from(patientSets).where(eq(patientSets.id, row.id)).get();

  if (stored === undefined) {
    throw new Error("Patient set disappeared right after insert");
  }

  return toPatientSet(stored);
}

export function getPatientSet(id: string): PatientSet | undefined {
  const row = db.select().from(patientSets).where(eq(patientSets.id, id)).get();

  return row === undefined ? undefined : toPatientSet(row);
}

/**
 * Every set with its current match count. Counts are computed on read, so a set
 * grows as matching records are imported.
 */
export function listPatientSets(): PatientSetWithCount[] {
  const rows = db.select().from(patientSets).all();
  const candidates = selectFilterableRecords();

  return rows
    .map((row) => {
      const set = toPatientSet(row);

      return {
        ...set,
        matchCount: candidates.filter((record) => matchesFilter(record, set.filter)).length,
      };
    })
    .sort((left, right) => right.createdAt - left.createdAt);
}

/** Ids of the records a filter selects, for scoping the scheduler's draw. */
export function matchingRecordIds(filter: PatientSetFilter): string[] {
  return selectFilterableRecords()
    .filter((record) => matchesFilter(record, filter))
    .map((record) => record.id);
}

/**
 * What a filter currently selects, for the set editor. Samples carry the chief
 * complaint, broad systems and complexity only: previewing a set must not spoil
 * the diagnosis the student is meant to work out, and detailed topics can.
 */
export function previewPatientSet(filter: PatientSetFilter): PatientSetPreview {
  const matches = selectFilterableRecords().filter((record) => matchesFilter(record, filter));

  return {
    matchCount: matches.length,
    samples: matches.slice(0, PREVIEW_SAMPLE_LIMIT).map((record) => ({
      chiefComplaint: record.chiefComplaint,
      systems: systemsForTopics(record.topics),
      complexity: record.complexity,
    })),
  };
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** Facet values in a fixed order, carrying zero counts for values nothing uses. */
function countedInOrder(order: readonly string[], counts: Map<string, number>) {
  return order.map((value) => ({ value, count: counts.get(value) ?? 0 }));
}

/**
 * The values a filter can be built from, each with how many records carry it.
 * Topics come from the library itself, since they are free text assigned at
 * import; systems are derived from them through the curated map. Systems and
 * the other two facets are fixed domain enums, listed in full so a
 * value no record uses is visibly empty rather than missing.
 */
export function listFacets(): PatientSetFacets {
  const systemCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  const complexityCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  for (const record of selectFilterableRecords()) {
    for (const system of systemsForTopics(record.topics)) {
      increment(systemCounts, system);
    }

    for (const topic of new Set(record.topics.map((entry) => entry.trim()).filter(Boolean))) {
      increment(topicCounts, topic);
    }

    increment(complexityCounts, record.complexity);

    for (const category of new Set(
      record.checklist.map((item) => item.category.trim()).filter(Boolean),
    )) {
      increment(categoryCounts, category);
    }
  }

  return {
    systems: countedInOrder(ORGAN_SYSTEMS, systemCounts),
    topics: [...topicCounts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((left, right) => left.value.localeCompare(right.value)),
    complexity: countedInOrder(COMPLEXITY_ORDER, complexityCounts),
    checklistCategories: countedInOrder(CHECKLIST_CATEGORIES, categoryCounts),
  };
}

/**
 * Sets as a portable bundle, all of them unless `ids` names a few. Filters
 * travel, ids and timestamps do not: an imported set is a new local set that
 * re-matches the local library.
 */
export function exportPatientSets(ids?: readonly string[]): PatientSetBundle {
  const wanted = ids === undefined ? undefined : new Set(ids);

  return {
    kind: PATIENT_SET_BUNDLE_KIND,
    version: PATIENT_SET_BUNDLE_VERSION,
    exportedAt: Date.now(),
    sets: db
      .select()
      .from(patientSets)
      .all()
      .filter((row) => wanted === undefined || wanted.has(row.id))
      .sort((left, right) => left.createdAt - right.createdAt)
      .map((row) => {
        const set = toPatientSet(row);

        return {
          name: set.name,
          filter: set.filter,
          ...(set.description === undefined ? {} : { description: set.description }),
        };
      }),
  };
}

/**
 * Adds the bundle's sets. A name already in use is reported as a duplicate and
 * left alone, so importing the same bundle twice is harmless and an import
 * never overwrites a set somebody is already studying from.
 */
export function importPatientSets(bundle: PatientSetBundle): ImportPatientSetsResult {
  const taken = new Set(
    db
      .select({ name: patientSets.name })
      .from(patientSets)
      .all()
      .map((row) => row.name.trim().toLowerCase()),
  );
  const results: ImportPatientSetResult[] = [];

  for (const input of bundle.sets) {
    const name = input.name.trim();
    const key = name.toLowerCase();

    if (taken.has(key)) {
      results.push({ name, status: "duplicate" });
      continue;
    }

    createPatientSet(input);
    taken.add(key);
    results.push({ name, status: "created" });
  }

  return {
    created: results.filter((result) => result.status === "created").length,
    duplicates: results.filter((result) => result.status === "duplicate").length,
    results,
  };
}
