import type { DiagnosisComparison, NextStepsCompleteness, NextStepsCorrectness } from "@app/shared";
import { z } from "zod";
import { getLlm, type LlmMessage } from "../llm/index.js";
import type { ChecklistEntry } from "./checklist.js";
import { matchesNurseResponse } from "./conduct.js";

export interface TranscriptLine {
  id: string;
  speaker: "student" | "patient";
  text: string;
  startMs: number;
  endMs: number;
}

export interface PersonaContext {
  baselineEmotion: string;
  concerns: string[];
}

export interface EmpathyOpportunity {
  patientUtteranceId: string;
  studentUtteranceId: string | null;
  addressed: boolean;
  rationale: string;
}

export interface EmpathyAnalysis {
  opportunities: EmpathyOpportunity[];
  /**
   * True when the evaluator output could not be validated. Scoring treats this
   * conservatively instead of assuming the student showed empathy.
   */
  failed?: boolean;
}

const CoverageResponseSchema = z.object({
  items: z.array(
    z.object({
      itemId: z.string(),
      coveredAtUtteranceId: z.string().nullable(),
    }),
  ),
});

const EmpathyResponseSchema = z.object({
  opportunities: z.array(
    z.object({
      patientUtteranceId: z.string(),
      studentUtteranceId: z.string().nullable(),
      addressed: z.boolean(),
      rationale: z.string().min(1),
    }),
  ),
});

const NextStepsResponseSchema = z.object({
  correctness: z.enum(["correct", "partial", "incorrect"]),
  completeness: z.enum(["complete", "partial", "incomplete"]),
  explanation: z.string().min(1),
});

const DiagnosisResponseSchema = z.object({
  match: z.enum(["correct", "partial", "incorrect"]),
  explanation: z.string().min(1),
});

/**
 * Wraps instructions and a machine-readable payload. The payload block is what
 * the deterministic mock parses, so every evaluator prompt carries one.
 */
export function evaluatorMessages(
  task: string,
  system: string,
  instructions: string,
  payload: unknown,
): LlmMessage[] {
  return [
    {
      role: "system",
      content: `${system}\n\nAlways answer with one JSON object and nothing else. Task identifier: "${task}".`,
    },
    {
      role: "user",
      content: `${instructions}\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\``,
    },
  ];
}

function buildUtteranceIndex(transcript: TranscriptLine[]): Map<string, number> {
  return new Map(transcript.map((line, index) => [line.id, index]));
}

function nearestStudentBefore(
  transcript: TranscriptLine[],
  index: number,
): TranscriptLine | undefined {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const line = transcript[cursor];

    if (line?.speaker === "student") {
      return line;
    }
  }

  return undefined;
}

function nearestStudentAfter(
  transcript: TranscriptLine[],
  index: number,
): TranscriptLine | undefined {
  for (let cursor = index + 1; cursor < transcript.length; cursor += 1) {
    const line = transcript[cursor];

    if (line?.speaker === "student") {
      return line;
    }
  }

  return undefined;
}

/**
 * Asks the evaluator which checklist items the student uncovered and at which
 * student utterance. Returned utterance ids are validated against the
 * transcript; a patient utterance is mapped back to the question that caused it.
 */
export async function analyseChecklistCoverage(
  checklist: ChecklistEntry[],
  transcript: TranscriptLine[],
): Promise<Map<string, string | null>> {
  const coverage = new Map<string, string | null>(
    checklist.map((item) => [item.itemId, null]),
  );

  if (checklist.length === 0) {
    return coverage;
  }

  const payload = {
    task: "checklist-coverage",
    items: checklist.map((item) => ({
      itemId: item.itemId,
      source: item.source,
      category: item.category,
      finding: item.finding,
    })),
    utterances: transcript.map((line, index) => ({
      index,
      id: line.id,
      speaker: line.speaker,
      text: line.text,
    })),
  };

  const response = await getLlm().json(
    evaluatorMessages(
      "checklist-coverage",
      "You evaluate medical history-taking transcripts for a training app. An item counts as covered when the student asked about it, or when the patient revealed it directly in answer to the student's question. The coverage point is always the student's utterance. Small talk, jokes, unrelated questions and nonsense must never count as coverage.",
      `For every checklist item return coveredAtUtteranceId: the id of the student utterance that asked about it, or null when it was never covered. Never return a patient utterance id. Return {"items":[{"itemId":"...","coveredAtUtteranceId":"..."|null}]} with one entry per item.`,
      payload,
    ),
    CoverageResponseSchema,
    { role: "evaluator", temperature: 0 },
  );

  const indexById = buildUtteranceIndex(transcript);
  const itemIds = new Set(checklist.map((item) => item.itemId));

  for (const answer of response.items) {
    if (!itemIds.has(answer.itemId)) {
      continue;
    }

    if (answer.coveredAtUtteranceId === null) {
      coverage.set(answer.itemId, null);
      continue;
    }

    const index = indexById.get(answer.coveredAtUtteranceId);

    if (index === undefined) {
      coverage.set(answer.itemId, null);
      continue;
    }

    const line = transcript[index];

    if (!line) {
      coverage.set(answer.itemId, null);
      continue;
    }

    if (line.speaker === "student") {
      coverage.set(answer.itemId, line.id);
      continue;
    }

    const question = nearestStudentBefore(transcript, index);
    coverage.set(answer.itemId, question?.id ?? null);
  }

  return coverage;
}

/**
 * Asks the evaluator which patient utterances carried emotion or a persona
 * concern, and whether the student's next reply used a NURSE response.
 */
export async function analyseEmpathy(
  persona: PersonaContext,
  transcript: TranscriptLine[],
): Promise<EmpathyAnalysis> {
  if (transcript.length === 0) {
    return { opportunities: [] };
  }

  const payload = {
    task: "empathy",
    baselineEmotion: persona.baselineEmotion,
    concerns: persona.concerns,
    utterances: transcript.map((line, index) => ({
      index,
      id: line.id,
      speaker: line.speaker,
      text: line.text,
    })),
  };

  let response: z.infer<typeof EmpathyResponseSchema>;

  try {
    response = await getLlm().json(
      evaluatorMessages(
        "empathy",
        "You are a strict empathy examiner for a medical history-taking training app. Score each student reply that follows an emotionally significant patient utterance against the NURSE rubric: Naming (name the emotion), Understanding (show you understand it), Respecting (acknowledge the patient's perspective), Supporting (reassure, offer partnership, take time) and Exploring (ask about the feeling or concern). A factual question or a change of topic is not empathy. Rudeness, dismissiveness, mockery, rushing the patient and unrelated small talk are the opposite of empathy and must always be marked as not addressed, with the reason in the rationale. Only count an utterance when the patient expresses a feeling, worry, fear, embarrassment, frustration, sadness or a personal concern about what the illness means for their life. A description of a physical symptom, a factual answer to a history question, or small talk is not an emotional moment.",
        `Return one opportunity for every patient utterance that shows emotion or a persona concern. patientUtteranceId must be the id of that patient utterance. studentUtteranceId must be the id of the student utterance that directly replies to it, or null when the patient spoke last. Set addressed to true only when that reply explicitly uses at least one NURSE element to respond to the emotion or concern; a bare question, advice, or moving on to the next topic is false. When the reply is rude, dismissive, mocking or unrelated, addressed is false and the rationale must say so. Rationales must cite what the student actually said. Do not invent utterance ids. Return {"opportunities":[{"patientUtteranceId":"...","studentUtteranceId":"..."|null,"addressed":true|false,"rationale":"..."}]}.`,
        payload,
      ),
      EmpathyResponseSchema,
      { role: "evaluator", temperature: 0 },
    );
  } catch (error) {
    console.warn(
      `Empathy evaluation failed, scoring conservatively: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { opportunities: [], failed: true };
  }

  const indexById = buildUtteranceIndex(transcript);
  const opportunities: EmpathyOpportunity[] = [];
  const seen = new Set<string>();
  let invalidOpportunities = 0;

  for (const answer of response.opportunities) {
    const patientIndex = indexById.get(answer.patientUtteranceId);

    if (patientIndex === undefined || transcript[patientIndex]?.speaker !== "patient") {
      invalidOpportunities += 1;
      continue;
    }

    if (seen.has(answer.patientUtteranceId)) {
      invalidOpportunities += 1;
      continue;
    }

    seen.add(answer.patientUtteranceId);

    let studentUtteranceId: string | null = null;

    if (answer.studentUtteranceId !== null) {
      const studentIndex = indexById.get(answer.studentUtteranceId);
      const candidate = studentIndex === undefined ? undefined : transcript[studentIndex];

      if (
        studentIndex !== undefined &&
        candidate?.speaker === "student" &&
        studentIndex > patientIndex
      ) {
        studentUtteranceId = candidate.id;
      }
    }

    if (studentUtteranceId === null) {
      const next = nearestStudentAfter(transcript, patientIndex);

      // The patient had the last word, so the student had no chance to reply.
      // Counting that as a missed opportunity would punish ending the session.
      if (!next) {
        continue;
      }

      studentUtteranceId = next.id;
    }

    const studentIndex =
      studentUtteranceId === null ? -1 : (indexById.get(studentUtteranceId) ?? -1);
    const studentLine = studentIndex === -1 ? undefined : transcript[studentIndex];
    const addressed =
      studentUtteranceId !== null &&
      (answer.addressed ||
        (studentLine !== undefined && matchesNurseResponse(studentLine.text)));

    opportunities.push({
      patientUtteranceId: answer.patientUtteranceId,
      studentUtteranceId: addressed ? studentUtteranceId : null,
      addressed,
      rationale: answer.rationale,
    });
  }

  opportunities.sort(
    (a, b) =>
      (indexById.get(a.patientUtteranceId) ?? 0) - (indexById.get(b.patientUtteranceId) ?? 0),
  );

  const failed = invalidOpportunities > 0 && opportunities.length === 0;
  return { opportunities, failed };
}

/** Compares the student's suspected diagnosis with the hidden case diagnosis. */
export async function compareDiagnosis(
  suspected: string,
  actual: string,
): Promise<DiagnosisComparison> {
  const response = await getLlm().json(
    evaluatorMessages(
      "diagnosis",
      "You compare a medical student's suspected diagnosis with the hidden diagnosis of a training case.",
      `Return match "correct" when the suspected diagnosis names the same condition (synonyms count), "partial" when it is related but imprecise or incomplete, and "incorrect" otherwise. Explain briefly. Return {"match":"correct"|"partial"|"incorrect","explanation":"..."}.`,
      { task: "diagnosis", suspected, actual },
    ),
    DiagnosisResponseSchema,
    { role: "evaluator", temperature: 0 },
  );

  return {
    suspected,
    actual,
    match: response.match,
    explanation: response.explanation,
  };
}

export interface NextStepsCase {
  briefing: string;
  chiefComplaint: string;
  diagnosis: string;
}

/**
 * Judges the student's proposed next steps in two dimensions: correct (no
 * unnecessary, low-yield or harmful steps) and complete (the key steps for
 * this case are covered).
 */
export async function assessNextSteps(
  steps: string,
  caseInfo: NextStepsCase,
): Promise<{ correctness: NextStepsCorrectness; completeness: NextStepsCompleteness; explanation: string }> {
  return getLlm().json(
    evaluatorMessages(
      "next-steps",
      "You assess the next steps (investigations and management) a medical student proposes after taking a history.",
      `Judge two things separately. correctness: "correct" when every step is appropriate for this case, "partial" when some are unnecessary or low-yield, "incorrect" when most are inappropriate or harmful or it is a shotgun list. completeness: "complete" when the key investigations and immediate management are covered, "partial" when important ones are missing, "incomplete" when most are missing. Explain briefly. Return {"correctness":"correct"|"partial"|"incorrect","completeness":"complete"|"partial"|"incomplete","explanation":"..."}.`,
      { task: "next-steps", steps, ...caseInfo },
    ),
    NextStepsResponseSchema,
    { role: "evaluator", temperature: 0 },
  );
}
