import { count } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../db/client.js";
import { personas, records } from "../db/schema.js";
import {
  SEED_SOURCE,
  getImportStats,
  seedAll,
  seedIfEmpty,
  seedPersonaAdapter,
  seedRecordAdapter,
} from "./index.js";

describe("seed dataset", () => {
  it("seeds an empty database and is idempotent", async () => {
    const first = await seedIfEmpty();

    expect(first.seeded).toBe(true);
    expect(first.summary.records.created).toBe(30);
    expect(first.summary.personas.created).toBe(15);

    const stats = getImportStats();
    expect(stats).toEqual({ records: 30, personas: 15, sessions: 0 });

    const second = await seedIfEmpty();
    expect(second.seeded).toBe(false);
    expect(getImportStats()).toEqual({ records: 30, personas: 15, sessions: 0 });
  });

  it("imports diverse, well-formed records", async () => {
    const stored = db.select().from(records).all();

    expect(stored).toHaveLength(30);

    for (const record of stored) {
      expect(record.source).toBe(SEED_SOURCE);
      expect(record.topics.length).toBeGreaterThan(0);
      expect(record.checklist.length).toBeGreaterThanOrEqual(6);
      expect(record.checklist.length).toBeLessThanOrEqual(12);
      expect(record.age).toBeGreaterThanOrEqual(0);
      expect(record.age).toBeLessThanOrEqual(130);
      expect(record.briefing.length).toBeGreaterThan(0);
    }

    const sexes = new Set(stored.map((record) => record.sex));
    expect(sexes).toEqual(new Set(["male", "female", "diverse"]));

    const topics = new Set(stored.flatMap((record) => record.topics));
    for (const topic of [
      "cardiology",
      "pulmonology",
      "gastroenterology",
      "neurology",
      "endocrinology",
      "infectious disease",
      "gynecology",
      "urology",
      "psychiatry",
      "musculoskeletal",
    ]) {
      expect(topics.has(topic)).toBe(true);
    }

    const complexities = new Set(stored.map((record) => record.complexity));
    expect(complexities).toEqual(new Set(["low", "medium", "high"]));
  });

  it("loads the same records through the dataset adapter", async () => {
    const loaded = [];

    for await (const record of seedRecordAdapter.load()) {
      loaded.push(record);
    }

    expect(loaded).toHaveLength(30);
    expect(loaded.every((record) => record.source === SEED_SOURCE)).toBe(true);

    let personaCount = 0;
    for await (const _persona of seedPersonaAdapter.load()) {
      personaCount += 1;
    }

    expect(personaCount).toBe(15);
  });

  it("reports duplicates when seeding again explicitly", async () => {
    const summary = await seedAll();

    expect(summary.records).toEqual({ created: 0, duplicates: 30 });
    expect(summary.personas).toEqual({ created: 0, duplicates: 15 });
    expect(db.select({ value: count() }).from(records).get()?.value).toBe(30);
    expect(db.select({ value: count() }).from(personas).get()?.value).toBe(15);
  });
});
