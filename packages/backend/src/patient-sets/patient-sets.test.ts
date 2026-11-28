import {
  ORGAN_SYSTEMS,
  PatientSetFilterSchema,
  isKnownTopic,
  systemsForTopics,
  type ChecklistItem,
  type Complexity,
  type NewMedicalRecord,
  type PatientSetFilter,
} from "@app/shared";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db/client.js";
import { patientSets, records } from "../db/schema.js";
import {
  createPatientSet,
  exportPatientSets,
  getPatientSet,
  importPatientSets,
  listFacets,
  listPatientSets,
  matchingRecordIds,
  previewPatientSet,
} from "./index.js";

function recordValues(options: {
  topics: string[];
  complexity?: Complexity;
  categories?: string[];
  chiefComplaint?: string;
}): NewMedicalRecord {
  const categories = options.categories ?? ["current complaint"];
  const checklist: ChecklistItem[] = categories.map((category, index) => ({
    id: `item-${index}`,
    category,
    finding: `finding ${index}`,
  }));

  return {
    source: "patient-sets-test",
    age: 50,
    sex: "female",
    chiefComplaint: options.chiefComplaint ?? "test complaint",
    historyOfPresentIllness: "test history",
    preExistingConditions: [],
    medication: [],
    allergies: [],
    familyHistory: [],
    socialHistory: [],
    diagnosis: "secret diagnosis",
    topics: options.topics,
    complexity: options.complexity ?? "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "test briefing",
    checklist,
  };
}

function seedRecord(
  id: string,
  options: {
    topics: string[];
    complexity?: Complexity;
    categories?: string[];
    chiefComplaint?: string;
  },
): void {
  db.insert(records)
    .values({ id, contentHash: `hash-${id}`, ...recordValues(options) })
    .run();
}

function filter(overrides: Partial<PatientSetFilter> = {}): PatientSetFilter {
  return { systems: [], topics: [], complexity: [], checklistCategories: [], ...overrides };
}

beforeEach(() => {
  db.delete(patientSets).run();
  db.delete(records).run();
});

describe("matchingRecordIds", () => {
  beforeEach(() => {
    seedRecord("cardio-low", { topics: ["cardiology"], complexity: "low" });
    seedRecord("cardio-high", {
      topics: ["cardiology", "emergency"],
      complexity: "high",
      categories: ["current complaint", "medication"],
    });
    seedRecord("neuro-medium", {
      topics: ["neurology"],
      complexity: "medium",
      categories: ["family history"],
    });
  });

  it("matches every record when no facet is set", () => {
    expect(matchingRecordIds(filter()).sort()).toEqual([
      "cardio-high",
      "cardio-low",
      "neuro-medium",
    ]);
  });

  it("treats values inside one facet as alternatives", () => {
    expect(matchingRecordIds(filter({ topics: ["cardiology"] })).sort()).toEqual([
      "cardio-high",
      "cardio-low",
    ]);
    expect(matchingRecordIds(filter({ complexity: ["low", "high"] })).sort()).toEqual([
      "cardio-high",
      "cardio-low",
    ]);
  });

  it("requires every non-empty facet to match", () => {
    expect(matchingRecordIds(filter({ topics: ["cardiology"], complexity: ["high"] }))).toEqual([
      "cardio-high",
    ]);
    expect(matchingRecordIds(filter({ topics: ["cardiology"], complexity: ["medium"] }))).toEqual(
      [],
    );
  });

  it("matches topics and categories case-insensitively", () => {
    expect(matchingRecordIds(filter({ topics: ["Cardiology"] })).sort()).toEqual([
      "cardio-high",
      "cardio-low",
    ]);
    expect(matchingRecordIds(filter({ checklistCategories: ["family history"] }))).toEqual([
      "neuro-medium",
    ]);
  });
});

describe("previewPatientSet", () => {
  it("counts matches and returns non-spoiler samples only", () => {
    seedRecord("one", { topics: ["cardiology"], chiefComplaint: "chest pain" });
    seedRecord("two", { topics: ["cardiology"], chiefComplaint: "palpitations" });

    const preview = previewPatientSet(filter({ topics: ["cardiology"] }));

    expect(preview.matchCount).toBe(2);
    expect(preview.samples).toHaveLength(2);
    expect(preview.samples.map((sample) => sample.chiefComplaint).sort()).toEqual([
      "chest pain",
      "palpitations",
    ]);
    // A sample must never leak the diagnosis or the checklist.
    for (const sample of preview.samples) {
      expect(Object.keys(sample).sort()).toEqual(["chiefComplaint", "complexity", "systems"]);
    }
  });

  it("caps samples at five while still counting every match", () => {
    for (let index = 0; index < 8; index += 1) {
      seedRecord(`record-${index}`, { topics: ["cardiology"] });
    }

    const preview = previewPatientSet(filter({ topics: ["cardiology"] }));

    expect(preview.matchCount).toBe(8);
    expect(preview.samples).toHaveLength(5);
  });
});

describe("organ systems", () => {
  it("matches by broad system without the detailed topic", () => {
    seedRecord("mi", { topics: ["cardiology", "acute chest pain", "myocardial infarction"] });
    seedRecord("valve", { topics: ["valvular heart disease"] });
    seedRecord("asthma", { topics: ["pulmonology", "asthma"] });

    expect(matchingRecordIds(filter({ systems: ["Cardiovascular"] })).sort()).toEqual([
      "mi",
      "valve",
    ]);
    expect(
      matchingRecordIds(filter({ systems: ["Cardiovascular", "Respiratory"] })).sort(),
    ).toEqual(["asthma", "mi", "valve"]);
  });

  it("gives a record every system its topics map to", () => {
    expect(systemsForTopics(["neurology", "meningitis"])).toEqual([
      "Neurological",
      "Infectious disease",
    ]);
  });

  it("uses the general system only when nothing specific maps", () => {
    expect(systemsForTopics(["geriatrics", "falls", "polypharmacy"])).toEqual([
      "General and multisystem",
    ]);
    expect(systemsForTopics(["endocrinology", "fatigue"])).toEqual(["Endocrine and metabolic"]);
    expect(systemsForTopics(["something new"])).toEqual(["General and multisystem"]);
  });

  it("accepts a system name given directly as a topic", () => {
    expect(systemsForTopics(["cardiovascular"])).toEqual(["Cardiovascular"]);
  });

  it("lists every system with counts, in fixed order", () => {
    seedRecord("mi", { topics: ["cardiology"] });
    seedRecord("tia", { topics: ["neurology", "stroke"] });

    const facets = listFacets();

    expect(facets.systems.map((entry) => entry.value)).toEqual([...ORGAN_SYSTEMS]);
    expect(facets.systems).toContainEqual({ value: "Cardiovascular", count: 1 });
    expect(facets.systems).toContainEqual({ value: "Neurological", count: 1 });
    expect(facets.systems).toContainEqual({ value: "Respiratory", count: 0 });
  });

  it("shows systems, not detailed topics, in preview samples", () => {
    seedRecord("mi", { topics: ["cardiology", "myocardial infarction"] });

    const [sample] = previewPatientSet(filter({ systems: ["Cardiovascular"] })).samples;

    expect(sample?.systems).toEqual(["Cardiovascular"]);
    expect(JSON.stringify(sample)).not.toContain("myocardial");
  });

  it("reads filters saved before systems existed", () => {
    const old = PatientSetFilterSchema.parse({
      topics: ["cardiology"],
      complexity: [],
      checklistCategories: [],
    });

    expect(old.systems).toEqual([]);
  });

  it("lists and matches a set stored before the systems facet existed", () => {
    seedRecord("cardio", { topics: ["cardiology"] });
    db.insert(patientSets)
      .values({
        id: "legacy",
        name: "Legacy",
        description: null,
        filter: { topics: ["cardiology"], complexity: [], checklistCategories: [] } as PatientSetFilter,
      })
      .run();

    const legacy = getPatientSet("legacy");

    expect(legacy?.filter.systems).toEqual([]);
    expect(listPatientSets().find((set) => set.id === "legacy")?.matchCount).toBe(1);
    expect(matchingRecordIds(legacy!.filter)).toEqual(["cardio"]);
  });

  it("knows every topic in the seed library", () => {
    const seed = JSON.parse(
      readFileSync(new URL("../../seed/records.json", import.meta.url), "utf8"),
    ) as { topics: string[] }[];
    const unknown = [
      ...new Set(seed.flatMap((record) => record.topics).filter((topic) => !isKnownTopic(topic))),
    ];

    expect(unknown).toEqual([]);
  });
});

describe("listFacets", () => {
  it("deduplicates and sorts the topics found in the library, with counts", () => {
    seedRecord("one", { topics: ["cardiology", "emergency"], complexity: "low" });
    seedRecord("two", { topics: ["cardiology", " neurology "], complexity: "low" });

    const facets = listFacets();

    expect(facets.topics).toEqual([
      { value: "cardiology", count: 2 },
      { value: "emergency", count: 1 },
      { value: "neurology", count: 1 },
    ]);
    expect(facets.complexity).toEqual([
      { value: "low", count: 2 },
      { value: "medium", count: 0 },
      { value: "high", count: 0 },
    ]);
    expect(facets.checklistCategories).toContainEqual({ value: "current complaint", count: 2 });
    // Every enum value stays listed even when nothing uses it.
    expect(facets.checklistCategories).toContainEqual({ value: "allergies", count: 0 });
  });

  it("counts a record once for a topic it repeats", () => {
    seedRecord("one", { topics: ["cardiology", "cardiology"] });

    expect(listFacets().topics).toEqual([{ value: "cardiology", count: 1 }]);
  });
});

describe("export and import", () => {
  it("round-trips sets through a bundle", () => {
    seedRecord("cardio", { topics: ["cardiology"] });
    createPatientSet({
      name: "Cardiology block",
      description: "three weeks",
      filter: filter({ topics: ["cardiology"] }),
    });
    createPatientSet({ name: "Everything", filter: filter() });

    const bundle = exportPatientSets();

    expect(bundle.kind).toBe("colloquium-patient-sets");
    expect(bundle.version).toBe(1);
    expect(bundle.sets).toEqual([
      {
        name: "Cardiology block",
        description: "three weeks",
        filter: filter({ topics: ["cardiology"] }),
      },
      { name: "Everything", filter: filter() },
    ]);

    // Importing into an empty library recreates both sets.
    db.delete(patientSets).run();
    const result = importPatientSets(bundle);

    expect(result).toEqual({
      created: 2,
      duplicates: 0,
      results: [
        { name: "Cardiology block", status: "created" },
        { name: "Everything", status: "created" },
      ],
    });
    expect(listPatientSets().map((set) => set.name).sort()).toEqual([
      "Cardiology block",
      "Everything",
    ]);
  });

  it("exports only the named sets", () => {
    const cardio = createPatientSet({
      name: "Cardio",
      filter: filter({ topics: ["cardiology"] }),
    });
    createPatientSet({ name: "Neuro", filter: filter({ topics: ["neurology"] }) });

    const bundle = exportPatientSets([cardio.id]);

    expect(bundle.sets).toEqual([{ name: "Cardio", filter: filter({ topics: ["cardiology"] }) }]);
    // No ids still means everything.
    expect(exportPatientSets().sets).toHaveLength(2);
    // An id nobody has simply contributes nothing.
    expect(exportPatientSets(["missing"]).sets).toEqual([]);
  });

  it("skips names already in use instead of overwriting them", () => {
    createPatientSet({ name: "Cardiology block", filter: filter({ complexity: ["high"] }) });

    const result = importPatientSets({
      kind: "colloquium-patient-sets",
      version: 1,
      exportedAt: Date.now(),
      sets: [
        { name: "  cardiology BLOCK  ", filter: filter({ topics: ["neurology"] }) },
        { name: "New set", filter: filter() },
      ],
    });

    expect(result.created).toBe(1);
    expect(result.duplicates).toBe(1);
    expect(result.results[0]).toEqual({ name: "cardiology BLOCK", status: "duplicate" });

    // The existing set keeps its own filter.
    const existing = listPatientSets().find((set) => set.name === "Cardiology block");
    expect(existing?.filter.complexity).toEqual(["high"]);
  });

  it("treats a duplicate inside one bundle as a duplicate", () => {
    const result = importPatientSets({
      kind: "colloquium-patient-sets",
      version: 1,
      exportedAt: Date.now(),
      sets: [
        { name: "Repeated", filter: filter() },
        { name: "Repeated", filter: filter() },
      ],
    });

    expect(result.created).toBe(1);
    expect(result.duplicates).toBe(1);
    expect(listPatientSets()).toHaveLength(1);
  });
});

describe("createPatientSet", () => {
  it("stores a set and reports its live match count", () => {
    seedRecord("cardio", { topics: ["cardiology"] });
    seedRecord("neuro", { topics: ["neurology"] });

    const created = createPatientSet({
      name: "  Cardiology block  ",
      description: "  three weeks  ",
      filter: filter({ topics: ["cardiology"] }),
    });

    expect(created.name).toBe("Cardiology block");
    expect(created.description).toBe("three weeks");
    expect(getPatientSet(created.id)?.filter.topics).toEqual(["cardiology"]);

    const listed = listPatientSets();

    expect(listed).toHaveLength(1);
    expect(listed[0]?.matchCount).toBe(1);

    // A later import that matches the filter joins the set.
    seedRecord("cardio-2", { topics: ["cardiology"] });
    expect(listPatientSets()[0]?.matchCount).toBe(2);
  });

  it("omits an empty description", () => {
    const created = createPatientSet({ name: "Nameless", description: "   ", filter: filter() });

    expect(created.description).toBeUndefined();
  });
});
