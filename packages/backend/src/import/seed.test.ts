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
    expect(first.summary.records.created).toBe(102);
    expect(first.summary.personas.created).toBe(30);

    const stats = getImportStats();
    expect(stats).toEqual({ records: 102, personas: 30, sessions: 0 });

    const second = await seedIfEmpty();
    expect(second.seeded).toBe(false);
    expect(getImportStats()).toEqual({ records: 102, personas: 30, sessions: 0 });
  });

  it("imports diverse, well-formed records", async () => {
    const stored = db.select().from(records).all();

    expect(stored).toHaveLength(102);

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

  it("gives every patient from 12 years a smoking and an alcohol history", () => {
    // Every history asks about both; without a fact the patient could only say "I don't know".
    const smoking = /smok|cigarette|pack-year|tobacco|cannabis/i;
    const alcohol = /alcohol|beer|wine|vodka|schnapps|spirits|binge|drinks (rarely|occasionally|socially|at weekends|more)|rarely drinks/i;

    for (const record of db.select().from(records).all()) {
      if (record.age < 12) {
        continue;
      }
      const social = record.socialHistory.join(" ");
      expect(social, `${record.diagnosis}: smoking`).toMatch(smoking);
      expect(social, `${record.diagnosis}: alcohol`).toMatch(alcohol);
      expect(social, `${record.diagnosis}: amount`).not.toMatch(/(^|, )Smokes($|,)/);
    }
  });

  it("loads the same records through the dataset adapter", async () => {
    const loaded = [];

    for await (const record of seedRecordAdapter.load()) {
      loaded.push(record);
    }

    expect(loaded).toHaveLength(102);
    expect(loaded.every((record) => record.source === SEED_SOURCE)).toBe(true);

    let personaCount = 0;
    for await (const _persona of seedPersonaAdapter.load()) {
      personaCount += 1;
    }

    expect(personaCount).toBe(30);
  });

  it("reports duplicates when seeding again explicitly", async () => {
    const summary = await seedAll();

    expect(summary.records).toEqual({ created: 0, duplicates: 102 });
    expect(summary.personas).toEqual({ created: 0, duplicates: 30 });
    expect(db.select({ value: count() }).from(records).get()?.value).toBe(102);
    expect(db.select({ value: count() }).from(personas).get()?.value).toBe(30);
  });
});
