import type { MedicalRecord, Persona, Session, Utterance } from "@app/shared";
import { describe, expect, it } from "vitest";
import { buildRunnerPrompt, runPatientTurn, withSentenceSpacing } from "./index.js";
import {
  buildTurnGuidance,
  disclosurePace,
  mayMentionUnrelatedDetails,
  TURN_GUIDANCE_MARKER,
} from "./style.js";

const persona: Persona = {
  id: "style-persona",
  personalityTraits: ["anxious"],
  baselineEmotion: "worried",
  talkativeness: "medium",
  healthLiteracy: "low",
  speechStyle: "short answers",
  concerns: ["fear of a heart attack"],
};

const stoic: Persona = {
  ...persona,
  id: "stoic",
  personalityTraits: ["stoic", "reserved"],
  talkativeness: "low",
  speechStyle: "Short factual answers",
};

const record: MedicalRecord = {
  id: "style-record",
  source: "test",
  age: 54,
  sex: "female",
  chiefComplaint: "Chest pain for two days.",
  historyOfPresentIllness: "The pain started two days ago while walking upstairs.",
  preExistingConditions: [],
  medication: ["metoprolol"],
  allergies: [],
  familyHistory: [],
  socialHistory: ["works as a teacher"],
  diagnosis: "acute myocardial infarction",
  topics: ["cardiology"],
  complexity: "medium",
  expectedDurationMinutes: 12,
  hardLimitMinutes: 18,
  briefing: "A woman with chest pain.",
  checklist: [{ id: "c1", category: "medication", finding: "takes metoprolol daily" }],
};

const session: Session = {
  id: "style-session",
  recordId: record.id,
  personaId: persona.id,
  patientName: "Clara",
  voice: "female-middle",
  concernsAttachment: "She fears a heart attack.",
  mode: "text",
  status: "active",
  startedAt: 0,
  endedAt: null,
  hardLimitMinutes: 18,
  suspectedDiagnosis: null,
  nextSteps: null,
  endReason: null,
};

function patientTurns(texts: string[]): Utterance[] {
  return texts.flatMap((text, index) => [
    { id: `s${index}`, sessionId: session.id, speaker: "student" as const, text: "Question?", startMs: 0, endMs: 0 },
    { id: `p${index}`, sessionId: session.id, speaker: "patient" as const, text, startMs: 0, endMs: 0 },
  ]);
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const token of stream) {
    text += token;
  }
  return text;
}

async function* tokens(parts: string[]): AsyncIterable<string> {
  yield* parts;
}

describe("buildTurnGuidance", () => {
  it("lets a worry show in about half of the turns, decided per session", () => {
    let allowed = 0;
    let suppressed = 0;

    for (let turn = 0; turn < 40; turn += 1) {
      const history = patientTurns(Array.from({ length: turn + 1 }, (_, index) => `Reply number ${index}.`));
      const guidance = buildTurnGuidance("session-a", persona, history, "When did it start?");
      allowed += guidance.includes("A worry may show") ? 1 : 0;
      suppressed += guidance.includes("Do not bring up your worries") ? 1 : 0;
    }

    expect(allowed + suppressed).toBe(40);
    expect(allowed).toBeGreaterThanOrEqual(12);
    expect(allowed).toBeLessThanOrEqual(28);
    expect(buildTurnGuidance("session-a", persona, patientTurns(["x."]), "When did it start?")).toBe(
      buildTurnGuidance("session-a", persona, patientTurns(["x."]), "When did it start?"),
    );
  });

  it("never asks to open with the worry, and always allows it when asked about worries", () => {
    const asked = buildTurnGuidance("s", persona, patientTurns(["Hi."]), "Is there anything you're worried about?");
    expect(asked).toContain("asking about your worries");

    const allowed = Array.from({ length: 10 }, (_, turn) =>
      buildTurnGuidance("s", persona, patientTurns(Array.from({ length: turn + 1 }, () => "x.")), "When?"),
    ).find((guidance) => guidance.includes("A worry may show"));
    expect(allowed).toContain("not as the opening words");
  });

  it("passes on how recent replies began so the model varies its openings", () => {
    const guidance = buildTurnGuidance(
      "s",
      persona,
      patientTurns(["Honestly, it hurts a lot.", "Well, since Monday.", "Honestly, I am not sure."]),
      "Where is it?",
    );
    expect(guidance).toContain('"Honestly, it hurts"');
    expect(guidance).toContain('"Well, since Monday"');
    expect(guidance).toContain("Start differently");
  });

  it("keeps first answers to the main complaint and handles open questions", () => {
    expect(buildTurnGuidance("s", persona, [], "What brings you in?")).toContain("say only your main complaint");
    expect(buildTurnGuidance("s", persona, patientTurns(["x."]), "Have you noticed anything else?")).toContain(
      "never list symptoms you do not have",
    );
    expect(buildTurnGuidance("s", persona, patientTurns(["x."]), "Can you tell me a bit more?")).toContain(
      "add a detail or two",
    );
  });
});

describe("disclosurePace", () => {
  it("is a tendency that grows with the case's findings and the persona's talkativeness", () => {
    expect(disclosurePace(6, stoic)).toBe(1);
    expect(disclosurePace(6, persona)).toBe(1);
    expect(disclosurePace(8, persona)).toBe(2);
    expect(disclosurePace(12, persona)).toBe(2);
    expect(disclosurePace(12, { ...persona, talkativeness: "high" })).toBe(3);
    expect(disclosurePace(12, stoic)).toBe(2);

    const prompt = buildRunnerPrompt(record, persona, session);
    expect(prompt).toContain("This is a tendency, not a rule.");
    expect(prompt).not.toContain("at most one new finding");
  });
});

describe("buildRunnerPrompt", () => {
  it("contains few-shot examples marked as style only and still hides the diagnosis", () => {
    const prompt = buildRunnerPrompt(record, persona, session);
    expect(prompt).toContain("## Examples of how real patients talk");
    expect(prompt).toContain("Copy only the style, never their facts.");
    expect(prompt).toContain("Never list things you do not have");
    expect(prompt).toContain('In your own words, you came because: "Chest pain for two days."');
    expect(prompt).not.toContain(record.diagnosis);
  });

  it("allows small unrelated details only for talkative or anxious personas", () => {
    expect(mayMentionUnrelatedDetails(persona)).toBe(true);
    expect(mayMentionUnrelatedDetails(stoic)).toBe(false);
    expect(buildRunnerPrompt(record, persona, session)).toContain("## Small unrelated details");
    expect(buildRunnerPrompt(record, stoic, session)).not.toContain("## Small unrelated details");
  });
});

describe("withSentenceSpacing", () => {
  it("separates glued sentences within and across tokens", async () => {
    expect(await collect(withSentenceSpacing(tokens(["It stays here.I have", " no other pain."])))).toBe(
      "It stays here. I have no other pain.",
    );
    expect(await collect(withSentenceSpacing(tokens(["It eases with rest.", "I never had this."])))).toBe(
      "It eases with rest. I never had this.",
    );
    expect(await collect(withSentenceSpacing(tokens(["Metformin 1.5 g, twice."])))).toBe("Metformin 1.5 g, twice.");
  });
});

describe("mock runner and turn guidance", () => {
  it("only lets a worry show when the guidance allows it", async () => {
    const history = patientTurns([]);
    const reply = await collect(
      runPatientTurn({ record, persona, session, history, studentMessage: "Is there anything you're worried about?" }),
    );
    expect(reply.toLowerCase()).toContain("heart attack");

    for (let turn = 1; turn < 12; turn += 1) {
      const earlier = patientTurns(Array.from({ length: turn }, (_, index) => `Reply ${index}.`));
      const guidance = buildTurnGuidance(session.id, persona, earlier, "What medication do you take?");
      const text = await collect(
        runPatientTurn({ record, persona, session, history: earlier, studentMessage: "What medication do you take?" }),
      );
      if (guidance.includes("Do not bring up your worries")) {
        expect(text.toLowerCase()).not.toContain("heart attack");
      }
      expect(guidance).toContain(TURN_GUIDANCE_MARKER);
    }
  });
});
