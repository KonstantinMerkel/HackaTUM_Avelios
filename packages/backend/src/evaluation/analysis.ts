import type { DiagnosisComparison } from "@app/shared";
import { z } from "zod";
import { getLlm, type LlmMessage } from "../llm/index.js";
import type { ChecklistEntry } from "./checklist.js";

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
      rationale: z.string(),
    }),
  ),
});

const DiagnosisResponseSchema = z.object({
  match: z.enum(["correct", "partial", "incorrect"]),
  explanation: z.string().min(1),
});

/**
 * Wraps instructions and a machine-readable payload. The payload block is what
 * the deterministic mock parses, so every evaluator prompt carries one.
 */
function evaluatorMessages(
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
      "You evaluate medical history-taking transcripts for a training app. An item counts as covered when the student asked about it, or when the patient revealed it directly in answer to the student's question. The coverage point is always the student's utterance.",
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

  const response = await getLlm().json(
    evaluatorMessages(
      "empathy",
      "You evaluate empathy in a medical history-taking training app. Rate the student's reply at each emotionally significant patient moment using the NURSE scheme: Naming, Understanding, Respecting, Supporting, Exploring.",
      `Return one opportunity for every patient utterance that shows emotion or a persona concern. patientUtteranceId is that patient utterance. studentUtteranceId is the student's next reply, or null when the patient spoke last. addressed is true only when that reply named, understood, respected, supported or explored the emotion. Add a short rationale. Return {"opportunities":[{"patientUtteranceId":"...","studentUtteranceId":"..."|null,"addressed":true|false,"rationale":"..."}]}.`,
      payload,
    ),
    EmpathyResponseSchema,
    { role: "evaluator", temperature: 0 },
  );

  const indexById = buildUtteranceIndex(transcript);
  const opportunities: EmpathyOpportunity[] = [];
  const seen = new Set<string>();

  for (const answer of response.opportunities) {
    const patientIndex = indexById.get(answer.patientUtteranceId);

    if (patientIndex === undefined || transcript[patientIndex]?.speaker !== "patient") {
      continue;
    }

    if (seen.has(answer.patientUtteranceId)) {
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
      studentUtteranceId = nearestStudentAfter(transcript, patientIndex)?.id ?? null;
    }

    const addressed = answer.addressed && studentUtteranceId !== null;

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

  return { opportunities };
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
