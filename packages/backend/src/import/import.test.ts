import type { NewMedicalRecord, NewPersona } from "@app/shared";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { personas, records } from "../db/schema.js";
import {
  CaseImportError,
  cleanInvestigations,
  syncSeedInvestigations,
  getImportStats,
  importPdf,
  importPersona,
  importRecord,
  parseCaseFile,
  pseudonymise,
} from "./index.js";

const CASE_FILE = `CASE FILE
Source: teaching-collection
Age: 62
Sex: male
Complexity: high
Briefing: A 62-year-old man was brought in by ambulance with chest pain.
Chief complaint: Crushing chest pain that spreads to my left arm.
History of present illness: The pain started three hours ago while shovelling snow and did not ease with rest.
Pre-existing conditions:
- Hypertension
- Type 2 diabetes mellitus
Medication:
- Metoprolol 47.5 mg once daily
Allergies:
- Penicillin (rash)
Family history:
- Father had a myocardial infarction at age 58
Social history:
- Retired bus mechanic
- Smokes 20 cigarettes per day
Topics: cardiology, acute chest pain, myocardial infarction
Diagnosis: Acute ST-elevation myocardial infarction
Checklist:
- [current complaint] Radiation of the pain to the left arm or jaw
- [medication] Takes metoprolol
- [allergies] Penicillin allergy with rash
`;

let recordCounter = 0;

function makeRecord(overrides: Partial<NewMedicalRecord> = {}): NewMedicalRecord {
  recordCounter += 1;

  return {
    source: "test-suite",
    age: 40,
    sex: "female",
    chiefComplaint: `Test complaint ${recordCounter}`,
    historyOfPresentIllness: `Test history ${recordCounter}`,
    preExistingConditions: ["Hypertension"],
    medication: ["Ramipril 5 mg once daily"],
    allergies: ["None known"],
    familyHistory: ["Mother has hypertension"],
    socialHistory: ["Non-smoker", "Lives with family"],
    diagnosis: `Test diagnosis ${recordCounter}`,
    topics: [`test topic ${recordCounter}`],
    complexity: "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: `A 40-year-old woman presents with test complaint ${recordCounter}.`,
    checklist: [
      {
        id: "current-complaint-1",
        category: "current complaint",
        finding: `Test finding ${recordCounter}`,
      },
    ],
    ...overrides,
  };
}

function makePersona(overrides: Partial<NewPersona> = {}): NewPersona {
  recordCounter += 1;

  return {
    personalityTraits: ["calm", "polite"],
    baselineEmotion: "relaxed",
    talkativeness: "medium",
    healthLiteracy: "medium",
    speechStyle: `Speaks in short sentences ${recordCounter}`,
    concerns: [`Test concern ${recordCounter}`],
    ...overrides,
  };
}

async function makePdf(text: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage([595, 842]);
  let y = 800;

  for (const line of text.split("\n")) {
    if (y < 50) {
      page = pdf.addPage([595, 842]);
      y = 800;
    }

    page.drawText(line, { x: 50, y, size: 10, font });
    y -= 14;
  }

  return pdf.save();
}

describe("parseCaseFile", () => {
  it("parses the labelled format into a new record", () => {
    const record = parseCaseFile(CASE_FILE, { source: "teaching.pdf" });

    expect(record.source).toBe("teaching.pdf");
    expect(record.age).toBe(62);
    expect(record.sex).toBe("male");
    expect(record.complexity).toBe("high");
    expect(record.expectedDurationMinutes).toBe(15);
    expect(record.hardLimitMinutes).toBe(23);
    expect(record.preExistingConditions).toEqual(["Hypertension", "Type 2 diabetes mellitus"]);
    expect(record.topics).toEqual(["cardiology", "acute chest pain", "myocardial infarction"]);
    expect(record.checklist).toHaveLength(3);
    expect(record.checklist[0]).toEqual({
      id: "current-complaint-1",
      category: "current complaint",
      finding: "Radiation of the pain to the left arm or jaw",
    });
    expect(record.checklist[1]?.category).toBe("medication");
  });

  it("reports missing required sections clearly", () => {
    const text = CASE_FILE.replace(/^Age:.*$/m, "");

    expect(() => parseCaseFile(text)).toThrow(CaseImportError);
    expect(() => parseCaseFile(text)).toThrow(/missing required sections: Age/);
  });

  it("rejects unknown checklist categories", () => {
    const text = CASE_FILE.replace("[medication]", "[nutrition]");

    expect(() => parseCaseFile(text)).toThrow(/Unknown checklist category "nutrition"/);
  });

  it("treats placeholder lists as empty", () => {
    const text = CASE_FILE.replace(
      "Allergies:\n- Penicillin (rash)",
      "Allergies:\n- None known",
    );

    expect(parseCaseFile(text).allergies).toEqual([]);
  });
});

describe("pseudonymise", () => {
  it("replaces direct identifiers with stable placeholders", () => {
    const input =
      "Mr John Smith called from 0170 1234567 or john@example.com on 12.03.2024. Address: 12 Oak Street. Name: Jane Doe. Patient ID: 1234567.";
    const output = pseudonymise(input);

    expect(output).toBe(
      "Mr [name] called from [phone] or [email] on [date]. Address: [address]. Name: [name]. Patient ID: [id].",
    );
  });
});

describe("importRecord", () => {
  it("pseudonymises, shifts age and deduplicates", async () => {
    const before = getImportStats().records;
    const input = makeRecord({
      age: 40,
      briefing:
        "A 40-year-old woman, Ms Jane Doe, lives at 12 Oak Street and can be reached on 0170 1234567.",
    });

    const first = await importRecord(input);
    expect(first.status).toBe("created");
    expect(getImportStats().records).toBe(before + 1);

    const stored = db.select().from(records).where(eq(records.id, first.recordId)).get();
    expect(stored).toBeDefined();
    expect(stored?.age).toBeGreaterThanOrEqual(38);
    expect(stored?.age).toBeLessThanOrEqual(42);
    expect(stored?.briefing).not.toContain("Jane");
    expect(stored?.briefing).not.toContain("Oak Street");
    expect(stored?.briefing).not.toContain("0170");
    expect(stored?.briefing).toContain("[name]");
    expect(stored?.briefing).toContain("[address]");
    expect(stored?.briefing).toContain("[phone]");
    expect(stored?.briefing).toContain(`${stored?.age}-year-old`);

    const second = await importRecord(input);
    expect(second).toEqual({ status: "duplicate", recordId: first.recordId });
    expect(getImportStats().records).toBe(before + 1);
  });

  it("derives the expected duration and hard time limit from complexity", async () => {
    const result = await importRecord(
      makeRecord({ complexity: "high", expectedDurationMinutes: 3, hardLimitMinutes: 8 }),
    );
    const stored = db.select().from(records).where(eq(records.id, result.recordId)).get();

    expect(stored?.expectedDurationMinutes).toBe(15);
    expect(stored?.hardLimitMinutes).toBe(23);
  });
});

describe("importPersona", () => {
  it("deduplicates personas by content", async () => {
    const before = getImportStats().personas;
    const input = makePersona();

    const first = await importPersona(input);
    const second = await importPersona(input);

    expect(first.status).toBe("created");
    expect(second).toEqual({ status: "duplicate", personaId: first.personaId });
    expect(getImportStats().personas).toBe(before + 1);

    const stored = db.select().from(personas).where(eq(personas.id, first.personaId)).get();
    expect(stored?.talkativeness).toBe("medium");
  });
});

describe("importPdf", () => {
  it("imports a generated case file and detects duplicates", async () => {
    const fixture = await readFile(
      new URL("../../fixtures/case-acute-chest-pain.pdf", import.meta.url),
    );
    const before = getImportStats().records;

    const first = await importPdf(new Uint8Array(fixture), "case-acute-chest-pain.pdf");
    const second = await importPdf(new Uint8Array(fixture), "case-acute-chest-pain.pdf");

    expect(first.status).toBe("created");
    expect(second).toEqual({ status: "duplicate", recordId: first.recordId });
    expect(getImportStats().records).toBe(before + 1);

    const stored = db.select().from(records).where(eq(records.id, first.recordId)).get();
    expect(stored?.source).toBe("case-acute-chest-pain.pdf");
    expect(stored?.diagnosis).toBe("Acute ST-elevation myocardial infarction");
    expect(stored?.age).toBeGreaterThanOrEqual(60);
    expect(stored?.age).toBeLessThanOrEqual(64);
  });

  it("falls back to the extractor mock when sections are missing", async () => {
    const pdf = await makePdf(
      "Unstructured admission note.\nA patient reports a headache and nausea since yesterday.",
    );

    const result = await importPdf(pdf, "unstructured.pdf");
    const stored = db.select().from(records).where(eq(records.id, result.recordId)).get();

    expect(result.status).toBe("created");
    expect(stored?.source).toBe("unstructured.pdf");
    expect(stored?.topics).toEqual(["unstructured case"]);
    expect(stored?.checklist.length).toBeGreaterThanOrEqual(1);
    expect(stored?.expectedDurationMinutes).toBe(12);
    expect(stored?.hardLimitMinutes).toBe(18);
  });
});

describe("import routes", () => {
  it("returns 400 for a file that is not a readable PDF", async () => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array([1, 2, 3])], "broken.pdf", { type: "application/pdf" }));

    const response = await app.request("/api/import/pdf", { method: "POST", body: form });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(400);
    expect(body.error).toContain("not a readable PDF");
  });

  it("imports PDF uploads over multipart", async () => {
    const fixture = await readFile(
      new URL("../../fixtures/case-asthma-exacerbation.pdf", import.meta.url),
    );
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(fixture)], "case-asthma-exacerbation.pdf", {
        type: "application/pdf",
      }),
    );

    const response = await app.request("/api/import/pdf", { method: "POST", body: form });
    const body = (await response.json()) as { status: string; recordId: string };

    expect(response.status).toBe(201);
    expect(body.status).toBe("created");
  });

  it("stores records and personas and reports stats", async () => {
    const record = makeRecord();
    const first = await app.request("/api/import/records", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record),
    });
    const second = await app.request("/api/import/records", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record),
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ status: "duplicate" });

    const personaResponse = await app.request("/api/import/personas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(makePersona()),
    });
    expect(personaResponse.status).toBe(201);

    const statsResponse = await app.request("/api/import/stats");
    const stats = (await statsResponse.json()) as { records: number; personas: number };

    expect(statsResponse.status).toBe(200);
    expect(stats.records).toBe(
      db.select({ value: count() }).from(records).get()?.value,
    );
    expect(stats.personas).toBe(
      db.select({ value: count() }).from(personas).get()?.value,
    );
  });

  it("rejects an invalid record body", async () => {
    const response = await app.request("/api/import/records", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ age: 40 }),
    });

    expect(response.status).toBe(400);
  });
});

describe("investigations on import", () => {
  it("generates investigations for an imported PDF through the extractor", async () => {
    const fixture = await readFile(new URL("../../fixtures/case-ectopic-pregnancy.pdf", import.meta.url));
    const result = await importPdf(new Uint8Array(fixture), "case-ectopic-pregnancy.pdf");
    const stored = db.select().from(records).where(eq(records.id, result.recordId)).get();

    expect(stored?.investigations.length).toBeGreaterThan(1);
    expect(stored?.investigations.find((entry) => entry.testId === "vitals")?.essential).toBe(true);
    expect(stored?.investigations.find((entry) => entry.testId === "pregnancy-test")).toMatchObject({
      abnormal: true,
      essential: true,
    });
  });

  it("keeps the content hash when investigations are added later", async () => {
    const bare = parseCaseFile(CASE_FILE, { source: "hash-check" });
    const first = await importRecord({ ...bare, chiefComplaint: "Unique hash check complaint" });
    const second = await importRecord({
      ...bare,
      chiefComplaint: "Unique hash check complaint",
      investigations: [{ testId: "ecg", result: "ST elevation.", abnormal: true, essential: true }],
    });

    expect(second).toEqual({ status: "duplicate", recordId: first.recordId });
  });

  it("drops unknown test ids and duplicates", () => {
    expect(
      cleanInvestigations([
        { testId: "ecg", result: " ST  elevation ", abnormal: true, essential: true },
        { testId: "ecg", result: "Second", abnormal: false, essential: false },
        { testId: "mri-everything", result: "x", abnormal: true, essential: true },
      ]),
    ).toEqual([{ testId: "ecg", result: "ST elevation", abnormal: true, essential: true }]);
  });

  it("copies bundled investigations onto stored seed records that have none", async () => {
    const bare = parseCaseFile(CASE_FILE, { source: "seed-sync" });
    const input = { ...bare, chiefComplaint: "Seed sync complaint" };
    const created = await importRecord(input);
    const filled = {
      ...input,
      investigations: [{ testId: "troponin", result: "Raised.", abnormal: true, essential: true }],
    };
    const adapter = { name: "test", async *load() { yield filled; } };

    expect(await syncSeedInvestigations(adapter)).toBe(1);
    expect(await syncSeedInvestigations(adapter)).toBe(0);
    expect(
      db.select().from(records).where(eq(records.id, created.recordId)).get()?.investigations,
    ).toEqual(filled.investigations);
  });
});
