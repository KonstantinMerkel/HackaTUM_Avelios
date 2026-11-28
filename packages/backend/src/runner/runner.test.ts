import type { MedicalRecord, Persona, Session } from "@app/shared";
import { describe, expect, it } from "vitest";
import { buildRunnerPrompt, buildVoiceInstructions, runPatientTurn } from "./index.js";

const record: MedicalRecord = {
  id: "runner-record",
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
  checklist: [
    { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
    { id: "c2", category: "medication", finding: "takes metoprolol daily" },
  ],
};

const persona: Persona = {
  id: "runner-persona",
  personalityTraits: ["anxious"],
  baselineEmotion: "worried",
  talkativeness: "medium",
  healthLiteracy: "low",
  speechStyle: "short answers",
  concerns: ["fear of a heart attack"],
};

const session: Session = {
  id: "runner-session",
  recordId: record.id,
  personaId: persona.id,
  patientName: "Clara",
  voice: "female-middle",
  concernsAttachment: "The patient fears the chest pain could mean a heart attack.",
  mode: "text",
  status: "active",
  startedAt: 1_700_000_000_000,
  endedAt: null,
  hardLimitMinutes: 18,
  suspectedDiagnosis: null,
  nextSteps: null,
  endReason: null,
};

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = "";

  for await (const token of stream) {
    text += token;
  }

  return text;
}

function ask(message: string): Promise<string> {
  return collect(
    runPatientTurn({ record, persona, session, history: [], studentMessage: message }),
  );
}

describe("buildRunnerPrompt", () => {
  const prompt = buildRunnerPrompt(record, persona, session);

  it("states the hard constraints from the specification", () => {
    expect(prompt).toContain("Only state medical facts that appear in the case data");
    expect(prompt).toContain("Never mention, name, guess at or hint at a diagnosis");
    expect(prompt).toContain("Reveal checklist findings only when the student asks about them");
    expect(prompt).toContain("with low talkativeness you answer briefly and reluctantly");
    expect(prompt).toContain("Your health literacy is low");
    expect(prompt).toContain("calm down and open up");
  });

  it("carries the patient, persona and checklist facts", () => {
    expect(prompt).toContain("Clara");
    expect(prompt).toContain("54-year-old female");
    expect(prompt).toContain("anxious");
    expect(prompt).toContain("fear of a heart attack");
    expect(prompt).toContain("pain radiates to the left arm");
    expect(prompt).toContain("takes metoprolol daily");
  });

  it("never includes the hidden diagnosis", () => {
    expect(prompt).not.toContain(record.diagnosis);
    expect(prompt).not.toMatch(/reveal[^.]{0,40}diagnosis/i);
  });
});

describe("buildVoiceInstructions", () => {
  const prompt = buildVoiceInstructions(record, persona, session);

  it("adds spoken delivery rules derived from the persona", () => {
    expect(prompt).toContain("## Voice delivery");
    expect(prompt).toContain("Baseline emotion: worried");
    expect(prompt).toContain("Speech style: short answers");
    expect(prompt).toContain("Talkativeness:");
    expect(prompt).toContain("anxious");
    expect(prompt).toContain("Never use markdown");
    expect(prompt).toContain("Keep turns short");
    expect(prompt).toContain("Never say you are an AI");
    expect(prompt).toContain("English");
    expect(prompt).toContain("fear of a heart attack");
  });

  it("never includes the checklist or the diagnosis", () => {
    expect(prompt).not.toContain("pain radiates to the left arm");
    expect(prompt).not.toContain("takes metoprolol daily");
    expect(prompt).not.toContain(record.diagnosis);
    expect(prompt).not.toContain('"checklist"');
  });
});

describe("runPatientTurn mock", () => {
  it("answers a medication question from the record", async () => {
    const reply = await ask("What medication do you take?");

    expect(reply).toContain("metoprolol");
  });

  it("answers a greeting with the chief complaint", async () => {
    const reply = await ask("Hello, doctor.");

    expect(reply.toLowerCase()).toContain("chest pain");
  });

  it("asks back about unexplained jargon when health literacy is low", async () => {
    const reply = await ask("Do you have any dyspnea?");

    expect(reply.toLowerCase()).toContain("what does that mean");
  });

  it("says it does not know for facts outside the record", async () => {
    const reply = await ask("What is your favourite football team?");

    expect(reply.toLowerCase()).toContain("not sure");
  });

  it("reveals allergies from the record", async () => {
    const reply = await ask("Do you have any allergies?");

    expect(reply).toContain("penicillin");
  });
});
