import { createDefaultSchedulerState, type PatternState, type StudentProfile } from "@app/shared";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../db/client.js";
import { embeddings, personas, records, sessions } from "../db/schema.js";
import { normalise, syncEmbeddings } from "../embedding/index.js";
import { seedAll } from "../import/index.js";
import { getCaseMap } from "./case-map.js";
import { clusterWeakPoints, type WeakPoint } from "./latent.js";
import { selectPair } from "./selection.js";

function seededRng(seed: number): () => number {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function weakPattern(kind: PatternState["kind"], strength: number): PatternState {
  return { kind, strength, ease: 1.5, interval: 1, dueAt: 0, lastScore: strength, reviewCount: 2 };
}

function profileWith(patterns: Record<string, PatternState>): StudentProfile {
  return {
    id: "local",
    schedulerState: { ...createDefaultSchedulerState(), sessionCount: 3, patterns },
    createdAt: 0,
    updatedAt: 0,
  };
}

function topicsOf(recordId: string): string[] {
  return db.select({ topics: records.topics }).from(records).where(eq(records.id, recordId)).get()?.topics ?? [];
}

function point(key: string, direction: number[], weight = 1): WeakPoint {
  return { key, vector: normalise(direction), weight, members: [] };
}

function shareMatching(
  profile: StudentProfile,
  wanted: string[],
  draws: number,
  seed: number,
): number {
  const rng = seededRng(seed);
  let hits = 0;

  for (let draw = 0; draw < draws; draw += 1) {
    const pair = selectPair(profile, rng);
    if (topicsOf(pair.recordId).some((topic) => wanted.includes(topic))) {
      hits += 1;
    }
  }

  return hits / draws;
}

beforeAll(async () => {
  await seedAll();
  await syncEmbeddings();
});

describe("clusterWeakPoints", () => {
  it("keeps one cluster when the weak points are close together", () => {
    const { clusters, silhouette } = clusterWeakPoints([
      point("topic:a", [1, 0.1, 0]),
      point("topic:b", [1, 0, 0.1]),
      point("topic:c", [1, 0.05, 0.05]),
    ]);

    expect(clusters).toHaveLength(1);
    expect(silhouette).toBeNull();
  });

  it("chooses k from the silhouette instead of averaging distant weaknesses", () => {
    const { clusters, silhouette } = clusterWeakPoints([
      point("topic:a1", [1, 0.1, 0]),
      point("topic:a2", [1, 0, 0.1]),
      point("topic:b1", [0, 1, 0.1]),
      point("topic:b2", [0.1, 1, 0]),
      point("topic:c1", [0, 0.1, 1]),
      point("topic:c2", [0.1, 0, 1]),
    ]);

    expect(clusters).toHaveLength(3);
    expect(silhouette).toBeGreaterThan(0.25);
    const groups = clusters.map((cluster) => cluster.points.map((item) => item.key[6]).join(""));
    expect(groups.sort()).toEqual(["aa", "bb", "cc"]);
  });
});

describe("syncEmbeddings", () => {
  it("embeds every record and persona once and projects records into [-1, 1]", async () => {
    const recordCount = db.select().from(records).all().length;
    const personaCount = db.select().from(personas).all().length;
    const rows = db.select().from(embeddings).all();

    expect(rows.filter((row) => row.kind === "record")).toHaveLength(recordCount);
    expect(rows.filter((row) => row.kind === "persona")).toHaveLength(personaCount);

    for (const row of rows.filter((item) => item.kind === "record")) {
      expect(Math.abs(row.mapX ?? 9)).toBeLessThanOrEqual(1);
      expect(Math.abs(row.mapY ?? 9)).toBeLessThanOrEqual(1);
    }

    const again = await syncEmbeddings();
    expect(again.embedded).toEqual({ records: 0, personas: 0 });
    expect(again.projected).toBe(false);
  });

  it("re-embeds a record whose content changed", async () => {
    const record = db.select().from(records).limit(1).get();
    expect(record).toBeDefined();

    db.update(records)
      .set({ diagnosis: `${record?.diagnosis ?? ""} (revised)` })
      .where(eq(records.id, record?.id ?? ""))
      .run();

    const result = await syncEmbeddings();
    expect(result.embedded).toEqual({ records: 1, personas: 0 });
    expect(result.projected).toBe(true);
  });
});

describe("latent selectPair", () => {
  it("draws records near a weak topic far more often than the scalar weights alone", () => {
    const profile = profileWith({ "topic:dermatology": weakPattern("topic", 15) });
    const latentShare = shareMatching(profile, ["dermatology"], 200, 7);

    const stored = db.select().from(embeddings).all();
    db.delete(embeddings).run();
    const scalarShare = shareMatching(profile, ["dermatology"], 200, 7);
    for (const row of stored) {
      db.insert(embeddings).values(row).run();
    }

    expect(latentShare).toBeGreaterThan(scalarShare + 0.2);
    expect(latentShare).toBeGreaterThan(0.5);
  });

  it("serves several distant weaknesses instead of their midpoint", () => {
    const profile = profileWith({
      "topic:dermatology": weakPattern("topic", 15),
      "topic:psychiatry": weakPattern("topic", 15),
    });
    const pair = selectPair(profile, seededRng(3));

    expect(pair.trace?.mode).toBe("latent");
    expect(pair.trace?.clusters.length).toBeGreaterThanOrEqual(2);

    const dermatology = shareMatching(profile, ["dermatology"], 300, 11);
    const psychiatry = shareMatching(profile, ["psychiatry"], 300, 11);
    expect(dermatology).toBeGreaterThan(0.15);
    expect(psychiatry).toBeGreaterThan(0.15);
  });

  it("explores away from recent cases and avoids repeating the last persona", () => {
    const record = db.select().from(records).limit(1).get();
    const persona = db.select().from(personas).limit(1).get();
    const now = Date.now();
    db.insert(sessions)
      .values({
        id: "latent-recent",
        recordId: record?.id ?? "",
        personaId: persona?.id ?? "",
        patientName: "Test Patient",
        voice: "female-middle",
        concernsAttachment: "test",
        mode: "text",
        status: "ended",
        startedAt: now,
        endedAt: now,
        hardLimitMinutes: 18,
        endReason: "student",
      })
      .run();

    const rng = seededRng(5);
    let samePersona = 0;
    let sameRecord = 0;

    for (let draw = 0; draw < 100; draw += 1) {
      const pair = selectPair(profileWith({}), rng);
      expect(pair.trace?.mode).toBe("exploration");
      samePersona += pair.personaId === persona?.id ? 1 : 0;
      sameRecord += pair.recordId === record?.id ? 1 : 0;
    }

    db.delete(sessions).where(eq(sessions.id, "latent-recent")).run();
    // Uniform would give about 3 of 100 for a pool of 30 personas.
    expect(samePersona).toBeLessThanOrEqual(3);
    expect(sameRecord).toBe(0);
  });
});

describe("recent records", () => {
  it("does not serve a just-played record again, even inside the weak focus", () => {
    const profile = profileWith({ "topic:dermatology": weakPattern("topic", 15) });
    const target = db
      .select({ id: records.id, topics: records.topics })
      .from(records)
      .all()
      .find((row) => row.topics.includes("dermatology"));
    const persona = db.select().from(personas).limit(1).get();
    const now = Date.now();
    db.insert(sessions)
      .values({
        id: "latent-just-played",
        recordId: target?.id ?? "",
        personaId: persona?.id ?? "",
        patientName: "Test Patient",
        voice: "female-middle",
        concernsAttachment: "test",
        mode: "text",
        status: "ended",
        startedAt: now,
        endedAt: now,
        hardLimitMinutes: 18,
        endReason: "student",
      })
      .run();

    const rng = seededRng(9);
    let repeats = 0;
    for (let draw = 0; draw < 200; draw += 1) {
      repeats += selectPair(profile, rng).recordId === target?.id ? 1 : 0;
    }

    db.delete(sessions).where(eq(sessions.id, "latent-just-played")).run();
    expect(repeats).toBeLessThanOrEqual(2);
  });
});

describe("getCaseMap", () => {
  it("maps every record without exposing diagnoses or checklists", () => {
    const map = getCaseMap();
    const json = JSON.stringify(map);
    const recordRows = db.select({ diagnosis: records.diagnosis }).from(records).all();

    expect(map.points).toHaveLength(recordRows.length);
    expect(map.groups.length).toBeGreaterThanOrEqual(5);
    expect(json).not.toContain("checklist");
    expect(json).not.toContain("diagnosis");
    for (const row of recordRows) {
      expect(json).not.toContain(row.diagnosis);
    }
  });
});
