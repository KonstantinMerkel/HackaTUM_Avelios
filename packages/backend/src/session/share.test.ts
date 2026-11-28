import type { ChecklistItem, NewMedicalRecord, NewPersona } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import { SessionError } from "./errors.js";
import { endSession, getSharedSessionBase, shareSession, startSession } from "./index.js";

const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
  { id: "c2", category: "medication", finding: "takes metoprolol daily" },
];

function recordValues(): NewMedicalRecord {
  return {
    source: "share-test",
    age: 54,
    sex: "female",
    chiefComplaint: "chest pain for two days",
    historyOfPresentIllness: "The pain started two days ago and spreads to the left arm.",
    preExistingConditions: ["hypertension"],
    medication: ["metoprolol"],
    allergies: ["penicillin"],
    familyHistory: ["father had a heart attack at 60"],
    socialHistory: ["smokes 10 cigarettes per day"],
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

function seed(recordId = "record-1", personaId = "persona-1"): void {
  db.insert(records)
    .values({ id: recordId, contentHash: `hash-${recordId}`, ...recordValues() })
    .run();
  db.insert(personas)
    .values({ id: personaId, contentHash: `hash-${personaId}`, ...personaValues() })
    .run();
}

beforeEach(() => {
  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

describe("shareSession", () => {
  it("refuses to share a session that has not ended", async () => {
    seed();
    const session = await startSession({ mode: "text" });

    const error = (() => {
      try {
        shareSession(session.id);
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).status).toBe(409);
  });

  it("hands out the same token on every call", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    endSession(session.id, "student", "myocardial infarction", "troponin and ECG");

    const first = shareSession(session.id);
    const second = shareSession(session.id);

    expect(first).toBe(second);
    expect(first.length).toBeGreaterThan(16);
  });

  it("404s for an unknown session", () => {
    const error = (() => {
      try {
        shareSession("missing");
        return null;
      } catch (caught) {
        return caught;
      }
    })();

    expect((error as SessionError).status).toBe(404);
  });
});

describe("getSharedSessionBase", () => {
  it("resolves a token to the session, its transcript and the revealed case", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    endSession(session.id, "student", "myocardial infarction", "troponin and ECG");

    const base = getSharedSessionBase(shareSession(session.id));

    expect(base?.sessionId).toBe(session.id);
    expect(base?.session.patientName).toBe(session.patientName);
    expect(base?.reveal.record.diagnosis).toBe("acute myocardial infarction");
    // The student-visible view still carries no diagnosis of its own.
    expect(JSON.stringify(base?.session)).not.toContain("myocardial");
  });

  it("returns undefined for an unknown token", () => {
    expect(getSharedSessionBase("not-a-token")).toBeUndefined();
  });
});

describe("the share routes", () => {
  it("serves feedback behind the token and 404s an unknown one", async () => {
    seed();
    const session = await startSession({ mode: "text" });
    endSession(session.id, "student", "myocardial infarction", "troponin and ECG");

    const minted = await app.request(`/api/sessions/${session.id}/share`, { method: "POST" });
    expect(minted.status).toBe(200);

    const { token } = (await minted.json()) as { token: string };
    const shared = await app.request(`/api/shared/${token}`);

    expect(shared.status).toBe(200);

    const body = (await shared.json()) as {
      session: { id: string };
      feedback: { sessionId: string };
      reveal: { record: { diagnosis: string } };
    };

    expect(body.session.id).toBe(session.id);
    expect(body.feedback.sessionId).toBe(session.id);
    expect(body.reveal.record.diagnosis).toBe("acute myocardial infarction");

    expect((await app.request("/api/shared/nope")).status).toBe(404);
  });
});
