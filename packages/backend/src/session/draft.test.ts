import type { ChecklistItem, NewMedicalRecord, NewPersona } from "@app/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import {
  feedback,
  patientSets,
  personas,
  records,
  sessionDrafts,
  sessions,
  utterances,
} from "../db/schema.js";
import { createPatientSet } from "../patient-sets/index.js";
import { createDraft, getDraft, getSession, startSession } from "./index.js";
const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
  { id: "c2", category: "medication", finding: "takes metoprolol daily" },
];

function recordValues(): NewMedicalRecord {
  return {
    source: "test",
    age: 54,
    sex: "female",
    chiefComplaint: "chest pain for two days",
    historyOfPresentIllness:
      "The pain started two days ago while walking upstairs. It feels tight and spreads to the left arm.",
    preExistingConditions: ["hypertension"],
    medication: ["metoprolol"],
    allergies: ["penicillin"],
    familyHistory: ["father had a heart attack at 60"],
    socialHistory: ["smokes 10 cigarettes per day", "works as a teacher"],
    diagnosis: "acute myocardial infarction",
    topics: ["acute chest pain", "cardiology"],
    complexity: "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "A 54-year-old woman presents with chest pain.",
    checklist,
  };
}

function personaValues(): NewPersona {
  return {
    personalityTraits: ["anxious"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a heart attack"],
  };
}

function seedPair(): void {
  db.insert(records)
    .values({ id: "record-1", contentHash: "hash-record-1", ...recordValues() })
    .run();
  db.insert(personas)
    .values({ id: "persona-1", contentHash: "hash-persona-1", ...personaValues() })
    .run();
}

/** A second case that a cardiology patient set must not select. */
function seedDecoyPair(): void {
  db.insert(records)
    .values({
      id: "record-2",
      contentHash: "hash-record-2",
      ...recordValues(),
      age: 71,
      sex: "male",
      chiefComplaint: "headache for three weeks",
      topics: ["headache", "neurology"],
      briefing: "A 71-year-old man presents with a headache.",
    })
    .run();
  db.insert(personas)
    .values({ id: "persona-2", contentHash: "hash-persona-2", ...personaValues() })
    .run();
}

function cardiologySet(name = "Cardiology") {
  return createPatientSet({
    name,
    filter: { topics: ["cardiology"], complexity: [], checklistCategories: [] },
  });
}

beforeEach(() => {
  db.delete(patientSets).run();
  db.delete(sessionDrafts).run();
  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

afterEach(() => {
  delete process.env.DEV_MODE;
});

describe("case drafts", () => {
  it("stores a draft without creating a session", async () => {
    seedPair();

    const draft = await createDraft();

    expect(draft.id).toBeTruthy();
    expect(draft.patientName).toBeTruthy();
    expect(draft.hardLimitMinutes).toBe(18);
    expect(db.select().from(sessionDrafts).all()).toHaveLength(1);
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it("never exposes the diagnosis, checklist or expected duration", async () => {
    seedPair();

    const draft = await createDraft();
    const serialized = JSON.stringify(draft);

    expect(Object.keys(draft).sort()).toEqual(
      ["age", "briefing", "demeanour", "hardLimitMinutes", "id", "patientName", "sex"].sort(),
    );
    expect(serialized).not.toContain("acute myocardial infarction");
    expect(serialized).not.toContain("pain radiates to the left arm");
    expect(serialized).not.toContain("expectedDurationMinutes");
    expect(draft.briefing).toBe(recordValues().briefing);
    expect(draft.demeanour).toBe("worried");
  });

  it("creates the session from the draft, keeps its details and deletes it", async () => {
    seedPair();
    const draft = await createDraft();
    const staleCreatedAt = Date.now() - 60 * 60_000;
    db.update(sessionDrafts)
      .set({ createdAt: staleCreatedAt })
      .where(eq(sessionDrafts.id, draft.id))
      .run();

    const session = await startSession({ draftId: draft.id, mode: "voice" });

    expect(session.recordId).toBe("record-1");
    expect(session.personaId).toBe("persona-1");
    expect(session.patientName).toBe(draft.patientName);
    expect(session.voice).toBeTruthy();
    expect(session.concernsAttachment).toContain("heart attack");
    expect(session.hardLimitMinutes).toBe(draft.hardLimitMinutes);
    expect(session.mode).toBe("voice");
    // The session clock starts at Begin conversation, not when the draft was made.
    expect(session.startedAt).toBeGreaterThan(staleCreatedAt + 1_000);
    expect(getDraft(draft.id)).toBeUndefined();
    expect(getSession(session.id)?.id).toBe(session.id);
  });

  it("rejects an unknown draft", async () => {
    await expect(startSession({ draftId: "missing", mode: "text" })).rejects.toMatchObject({
      code: "not_found",
      status: 404,
    });
  });

  it("rejects a draft whose pair was used by another draft", async () => {
    seedPair();
    const first = await createDraft();
    const second = await createDraft();

    await startSession({ draftId: first.id, mode: "text" });

    await expect(startSession({ draftId: second.id, mode: "text" })).rejects.toMatchObject({
      code: "no_pair",
      status: 409,
    });
    expect(getDraft(second.id)).toBeUndefined();
  });

  it("prunes drafts older than a day when a new draft is created", async () => {
    seedPair();
    const old = await createDraft();
    db.update(sessionDrafts)
      .set({ createdAt: Date.now() - 25 * 60 * 60_000 })
      .where(eq(sessionDrafts.id, old.id))
      .run();

    const fresh = await createDraft();

    expect(getDraft(old.id)).toBeUndefined();
    expect(getDraft(fresh.id)).toBeDefined();
    expect(db.select().from(sessionDrafts).all()).toHaveLength(1);
  });

  it("exposes draft routes and rejects an unknown draft on session start", async () => {    seedPair();

    const created = await app.request("/api/drafts", { method: "POST" });
    expect(created.status).toBe(201);
    const draft = (await created.json()) as { id: string; patientName: string };

    const fetched = await app.request(`/api/drafts/${draft.id}`);
    expect(fetched.status).toBe(200);
    await expect(fetched.json()).resolves.toMatchObject({ id: draft.id });

    const started = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draftId: draft.id, mode: "text" }),
    });
    expect(started.status).toBe(201);
    await expect(started.json()).resolves.toMatchObject({ patientName: draft.patientName });

    const gone = await app.request(`/api/drafts/${draft.id}`);
    expect(gone.status).toBe(404);

    const unknown = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draftId: "missing", mode: "text" }),
    });
    expect(unknown.status).toBe(404);
  });

  it("scopes the draft draw to a patient set", async () => {
    seedPair();
    seedDecoyPair();
    const set = cardiologySet();

    const draft = await createDraft({ patientSetId: set.id });

    expect(draft.age).toBe(recordValues().age);
    expect(draft.briefing).toBe(recordValues().briefing);
    expect(draft).not.toHaveProperty("dev");
  });

  it("rejects an unknown or empty patient set at draft creation", async () => {
    seedPair();
    seedDecoyPair();

    await expect(createDraft({ patientSetId: "missing" })).rejects.toMatchObject({
      code: "not_found",
      status: 404,
    });

    const empty = createPatientSet({
      name: "No cases",
      filter: { topics: ["nothing-matches"], complexity: [], checklistCategories: [] },
    });

    await expect(createDraft({ patientSetId: empty.id })).rejects.toMatchObject({
      code: "no_pair",
      status: 409,
    });
    expect(db.select().from(sessionDrafts).all()).toHaveLength(0);
  });

  it("accepts an optional patientSetId on POST /api/drafts", async () => {
    seedPair();
    seedDecoyPair();
    const set = cardiologySet();

    const created = await app.request("/api/drafts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ patientSetId: set.id }),
    });
    expect(created.status).toBe(201);

    const draft = (await created.json()) as { id: string; age: number; briefing: string };
    expect(draft.age).toBe(recordValues().age);
    expect(draft.briefing).toBe(recordValues().briefing);
    expect(draft).not.toHaveProperty("dev");

    const fetched = await app.request(`/api/drafts/${draft.id}`);
    expect(fetched.status).toBe(200);

    const started = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draftId: draft.id, mode: "text" }),
    });
    expect(started.status).toBe(201);
  });

  it("exposes dev data on the draft only in dev mode", async () => {
    seedPair();
    const draft = await createDraft();

    expect(draft).not.toHaveProperty("dev");

    process.env.DEV_MODE = "1";
    const withDev = getDraft(draft.id);
    expect(withDev?.dev?.record.id).toBe("record-1");
    expect(withDev?.dev?.record.diagnosis).toBe("acute myocardial infarction");
    expect(withDev?.dev?.persona.id).toBe("persona-1");
    expect(withDev?.dev?.voice).toBeTruthy();
    expect(withDev).not.toHaveProperty("diagnosis");

    const fetched = await app.request(`/api/drafts/${draft.id}`);
    const body = (await fetched.json()) as {
      dev?: { record: { diagnosis: string } };
    };
    expect(body.dev?.record.diagnosis).toBe("acute myocardial infarction");
  });

  it("keeps the diagnosis and next steps entered when a draft session ends", async () => {
    seedPair();
    const draft = await createDraft();
    const session = await startSession({ draftId: draft.id, mode: "text" });

    const ended = await app.request(`/api/sessions/${session.id}/end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        suspectedDiagnosis: "acute myocardial infarction",
        nextSteps: "ECG and troponin",
      }),
    });

    expect(ended.status).toBe(200);
    await expect(ended.json()).resolves.toMatchObject({ status: "ended" });
    expect(getSession(session.id)?.suspectedDiagnosis).toBe("acute myocardial infarction");
    expect(getSession(session.id)?.nextSteps).toBe("ECG and troponin");
  });
});
