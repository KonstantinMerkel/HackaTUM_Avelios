import type {
  ChoiceAnswer,
  DecisionMockAnswer,
  DecisionQuestion,
  NoulAnswer,
} from "../decision/index.js";
import { registerDecisionMockHandler } from "../decision/index.js";
import { classifyNurseElement, classifyTone, type NurseElement, type Tone } from "./conduct.js";
import {
  assessNextStepsText,
  compareDiagnosisText,
  countItemMatches,
  investigationIndicationText,
  isEmotionalText,
  itemKeywords,
  looksLikeQuestion,
  mentionsConcern,
  patientMatchesRequired,
  type ChecklistHint,
} from "./heuristics.js";
import { detectJargon } from "./jargon.js";

/**
 * Deterministic answers for the decision mock. They reuse the same conduct,
 * keyword and emotion rules as the LLM evaluator mock so both paths reach the
 * same conclusions without a provider key. Borderline heuristics answer with
 * low confidence so the confidence gating in `signals.ts` is exercised.
 */

const TONES: readonly Tone[] = ["empathic", "neutral", "dismissive", "rude", "irrelevant"];
const NURSE_ELEMENTS: readonly NurseElement[] = [
  "naming",
  "understanding",
  "respecting",
  "supporting",
  "exploring",
  "none",
];
const DIAGNOSIS_CHOICES = ["correct", "partial", "incorrect"] as const;

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function distribute<K extends string>(
  keys: readonly K[],
  chosen: K,
  probability: number,
): Record<K, number> {
  const rest = (1 - probability) / Math.max(1, keys.length - 1);
  const probabilities = {} as Record<K, number>;

  for (const key of keys) {
    probabilities[key] = key === chosen ? probability : rest;
  }

  return probabilities;
}

function choiceAnswer<K extends string>(
  keys: readonly K[],
  chosen: K,
  probability: number,
): ChoiceAnswer<K> {
  return {
    type: "choice",
    choice: chosen,
    probabilities: distribute(keys, chosen, probability),
    confidence: probability,
  };
}

function noulAnswer(probability: number): NoulAnswer {
  return { type: "noul", noul: Math.max(0, Math.min(1, probability)) };
}

/** Reads the checklist item that a coverage question carries in its instructions. */
function instructionItem(question: DecisionQuestion): ChecklistHint | undefined {
  const instructions = asObject(question.instructions);
  const item = instructions ? asObject(instructions.item) : undefined;
  const itemId = item ? asString(item.itemId) : undefined;

  if (!item || !itemId) {
    return undefined;
  }

  return {
    itemId,
    source: asString(item.source) ?? "case",
    category: asString(item.category) ?? "",
    finding: asString(item.finding) ?? "",
  };
}

function coverageAnswer(
  item: ChecklistHint,
  studentText: string,
  patientText: string,
): NoulAnswer {
  const { required } = itemKeywords(item);
  const matched = countItemMatches(studentText, item);

  if (required > 0 && matched >= required) {
    return noulAnswer(0.9);
  }

  // A patient can reveal a finding in their own words in answer to the question.
  if (
    patientText.length > 0 &&
    looksLikeQuestion(studentText) &&
    countItemMatches(patientText, item) >= patientMatchesRequired(item)
  ) {
    return noulAnswer(0.85);
  }

  // A single keyword may or may not be the finding: leave it to confidence gating.
  if (matched > 0) {
    return noulAnswer(0.5);
  }

  return noulAnswer(0.05);
}

function studentTurnAnswers(
  record: JsonObject,
  questions: Record<string, DecisionQuestion>,
): Record<string, DecisionMockAnswer> {
  const studentTurn = asObject(record.studentTurn);
  const text = studentTurn ? (asString(studentTurn.text) ?? "") : "";
  const patientAfter = asObject(record.patientAfter);
  const patientText = patientAfter ? (asString(patientAfter.text) ?? "") : "";
  const answers: Record<string, DecisionMockAnswer> = {};

  for (const [id, question] of Object.entries(questions)) {
    if (id === "tone") {
      const tone = classifyTone(text);
      // A neutral read is the least certain: the turn may still be warm or cold.
      answers[id] = choiceAnswer(TONES, tone, tone === "neutral" ? 0.55 : 0.9);
      continue;
    }

    if (id === "nurse") {
      const element = classifyNurseElement(text);
      const confidence = element === "none" && looksLikeQuestion(text) ? 0.5 : 0.9;
      answers[id] = choiceAnswer(NURSE_ELEMENTS, element, confidence);
      continue;
    }

    if (id === "unexplainedJargon") {
      const flags = detectJargon([
        { id: "turn", speaker: "student", text, startMs: 0, endMs: 0 },
      ]);
      answers[id] = noulAnswer(flags.length > 0 ? 0.9 : 0.05);
      continue;
    }

    if (id.startsWith("covers:")) {
      const item = instructionItem(question);

      if (item) {
        answers[id] = coverageAnswer(item, text, patientText);
      }
    }
  }

  return answers;
}

function patientTurnAnswers(
  record: JsonObject,
  questions: Record<string, DecisionQuestion>,
): Record<string, DecisionMockAnswer> {
  const patientTurn = asObject(record.patientTurn);
  const text = patientTurn ? (asString(patientTurn.text) ?? "") : "";
  const persona = asObject(record.persona);
  const concerns = Array.isArray(persona?.concerns)
    ? persona.concerns.filter((value): value is string => typeof value === "string")
    : [];
  const answers: Record<string, DecisionMockAnswer> = {};

  for (const id of Object.keys(questions)) {
    if (id !== "isEmotional") {
      continue;
    }

    if (isEmotionalText(text)) {
      answers[id] = noulAnswer(0.9);
      continue;
    }

    // Naming a concern's topic is not an emotion on its own, so this stays in
    // the uncertain band instead of counting as an emotional moment.
    answers[id] = noulAnswer(mentionsConcern(text, concerns) ? 0.45 : 0.05);
  }

  return answers;
}

function diagnosisAnswers(
  record: JsonObject,
  questions: Record<string, DecisionQuestion>,
): Record<string, DecisionMockAnswer> {
  const suspected = asString(record.suspected) ?? "";
  const actual = asString(record.actual) ?? "";
  const hint = compareDiagnosisText(suspected, actual);
  const answers: Record<string, DecisionMockAnswer> = {};

  if ("diagnosis" in questions) {
    answers.diagnosis = choiceAnswer(
      DIAGNOSIS_CHOICES,
      hint.match,
      hint.match === "partial" ? 0.8 : 0.9,
    );
  }

  return answers;
}

function nextStepsAnswers(
  record: JsonObject,
  questions: Record<string, DecisionQuestion>,
): Record<string, DecisionMockAnswer> {
  const hint = assessNextStepsText(asString(record.steps) ?? "");
  const answers: Record<string, DecisionMockAnswer> = {};

  if ("correctness" in questions) {
    answers.correctness = choiceAnswer(["correct", "partial", "incorrect"] as const, hint.correctness, 0.85);
  }

  if ("completeness" in questions) {
    answers.completeness = choiceAnswer(["complete", "partial", "incomplete"] as const, hint.completeness, 0.85);
  }

  return answers;
}


function investigationContextText(record: JsonObject): { test: { name: string; keywords: string[] }; text: string } {
  const test = asObject(record.test) ?? {};
  const caseInfo = asObject(record.case) ?? {};
  const lines = Array.isArray(record.transcriptBefore) ? record.transcriptBefore : [];
  const text = [
    asString(caseInfo.chiefComplaint) ?? "",
    asString(caseInfo.diagnosis) ?? "",
    Array.isArray(caseInfo.topics) ? caseInfo.topics.join(" ") : "",
    ...lines.map((line) => asString(asObject(line)?.text) ?? ""),
  ].join(" ");

  return {
    test: {
      name: asString(test.name) ?? "",
      keywords: Array.isArray(test.keywords) ? test.keywords.filter((value): value is string => typeof value === "string") : [],
    },
    text,
  };
}

function investigationAnswers(
  record: JsonObject,
  questions: Record<string, DecisionQuestion>,
): Record<string, DecisionMockAnswer> {
  const { test, text } = investigationContextText(record);
  const hint = investigationIndicationText(test, text);
  const answers: Record<string, DecisionMockAnswer> = {};

  if ("indication" in questions) {
    answers.indication = choiceAnswer(
      ["indicated", "defensible", "unnecessary"] as const,
      hint,
      hint === "defensible" ? 0.65 : 0.8,
    );
  }

  return answers;
}

function evaluationDecisionMock(
  state: unknown,
  questions: Record<string, DecisionQuestion>,
): Partial<Record<string, DecisionMockAnswer>> | undefined {
  const record = asObject(state);
  const role = record ? asString(record.role) : undefined;

  switch (role) {
    case "student-turn":
      return studentTurnAnswers(record ?? {}, questions);
    case "patient-turn":
      return patientTurnAnswers(record ?? {}, questions);
    case "diagnosis":
      return diagnosisAnswers(record ?? {}, questions);
    case "next-steps":
      return nextStepsAnswers(record ?? {}, questions);
    case "investigation":
      return investigationAnswers(record ?? {}, questions);
    default:
      return undefined;
  }
}

let installed: (() => void) | undefined;

/**
 * Registers the evaluation handler once. Safe to call from the runtime path and
 * from tests that enable `DECISION_MOCK` after module import.
 */
export function installEvaluationDecisionMock(): () => void {
  if (installed) {
    return () => undefined;
  }

  installed = registerDecisionMockHandler(evaluationDecisionMock);
  return () => {
    installed?.();
    installed = undefined;
  };
}

/** Installs the handler when the decision mock is selected. */
export function ensureEvaluationDecisionMock(): void {
  if (process.env.DECISION_MOCK === "1") {
    installEvaluationDecisionMock();
  }
}

if (process.env.DECISION_MOCK === "1") {
  installEvaluationDecisionMock();
}
