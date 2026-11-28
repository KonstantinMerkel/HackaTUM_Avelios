import type { LlmMessage } from "../llm/index.js";
import { registerMockHandler } from "../llm/index.js";
import { matchesNurseResponse } from "./conduct.js";
import {
  assessNextStepsText,
  compareDiagnosisText,
  countItemMatches,
  investigationIndicationText,
  isEmotionalText,
  itemKeywords,
  looksLikeQuestion,
  patientMatchesRequired,
  type ChecklistHint,
} from "./heuristics.js";

/**
 * Deterministic evaluator used when the mock LLM is active. Every evaluator
 * prompt carries a fenced JSON payload; this handler reads it and answers with
 * keyword matching so the whole app works without a provider key.
 */

type JsonObject = Record<string, unknown>;

interface MockUtterance {
  id: string;
  speaker: string;
  text: string;
}

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Reads the last fenced JSON payload from the prompt messages. */
function extractPayload(messages: LlmMessage[]): JsonObject | undefined {
  const text = messages.map((message) => message.content).join("\n");
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const block = blocks.at(-1)?.[1];

  if (!block) {
    return undefined;
  }

  try {
    return asObject(JSON.parse(block));
  } catch {
    return undefined;
  }
}

function readItems(payload: JsonObject): ChecklistHint[] {
  const items = payload.items;

  if (!Array.isArray(items)) {
    return [];
  }

  return items.flatMap((value) => {
    const item = asObject(value);
    const itemId = item ? asString(item.itemId) : undefined;

    if (!item || !itemId) {
      return [];
    }

    return [
      {
        itemId,
        source: asString(item.source) ?? "case",
        category: asString(item.category) ?? "",
        finding: asString(item.finding) ?? "",
      },
    ];
  });
}

function readUtterances(payload: JsonObject): MockUtterance[] {
  const utterances = payload.utterances;

  if (!Array.isArray(utterances)) {
    return [];
  }

  return utterances.flatMap((value) => {
    const utterance = asObject(value);
    const id = utterance ? asString(utterance.id) : undefined;
    const text = utterance ? asString(utterance.text) : undefined;

    if (!utterance || !id || text === undefined) {
      return [];
    }

    return [{ id, speaker: asString(utterance.speaker) ?? "", text }];
  });
}

function coverChecklist(payload: JsonObject): unknown {
  const items = readItems(payload);
  const utterances = readUtterances(payload);

  const coveredAt = new Map<string, string | null>();

  for (const item of items) {
    const { required } = itemKeywords(item);
    let found: string | null = null;

    if (required > 0) {
      for (let index = 0; index < utterances.length; index += 1) {
        const utterance = utterances[index];

        if (!utterance) {
          continue;
        }

        if (utterance.speaker === "student") {
          if (countItemMatches(utterance.text, item) >= required) {
            found = utterance.id;
            break;
          }

          continue;
        }

        // A patient can reveal a finding in their own words without echoing
        // every keyword of the checklist label, for example "combined oral
        // contraceptive" for "contraceptive pill". One clear match in a
        // patient answer is enough.
        if (countItemMatches(utterance.text, item) < patientMatchesRequired(item)) {
          continue;
        }

        const question = index > 0 ? utterances[index - 1] : undefined;

        if (question?.speaker === "student" && looksLikeQuestion(question.text)) {
          found = question.id;
          break;
        }
      }
    }

    coveredAt.set(item.itemId, found);
  }

  return {
    items: items.map((item) => ({
      itemId: item.itemId,
      coveredAtUtteranceId: coveredAt.get(item.itemId) ?? null,
    })),
  };
}

function analyseEmpathyMock(payload: JsonObject): unknown {
  const utterances = readUtterances(payload);
  const opportunities: unknown[] = [];

  for (let index = 0; index < utterances.length; index += 1) {
    const patient = utterances[index];

    if (!patient || patient.speaker !== "patient" || !isEmotionalText(patient.text)) {
      continue;
    }

    const reply = utterances.slice(index + 1).find((line) => line.speaker === "student");

    // If the patient spoke last, the student had no chance to answer.
    if (!reply) {
      continue;
    }

    const addressed = matchesNurseResponse(reply.text);

    opportunities.push({
      patientUtteranceId: patient.id,
      studentUtteranceId: reply.id,
      addressed,
      rationale: addressed
        ? "The student named, understood, respected, supported or explored the patient's emotion."
        : "The patient showed emotion and the student did not respond to it.",
    });
  }

  return { opportunities };
}

function compareDiagnosisMock(payload: JsonObject): unknown {
  const suspected = asString(payload.suspected) ?? "";
  const actual = asString(payload.actual) ?? "";

  return compareDiagnosisText(suspected, actual);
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

function evaluatorMock(messages: LlmMessage[]): unknown {
  const payload = extractPayload(messages);

  if (!payload) {
    return {};
  }

  switch (payload.task) {
    case "checklist-coverage":
      return coverChecklist(payload);
    case "empathy":
      return analyseEmpathyMock(payload);
    case "diagnosis":
      return compareDiagnosisMock(payload);
    case "next-steps":
      return assessNextStepsText(typeof payload.steps === "string" ? payload.steps : "");
    case "investigation-indication": {
      const { test, text } = investigationContextText(payload);
      const verdict = investigationIndicationText(test, text);
      return {
        verdict,
        reason:
          verdict === "unnecessary"
            ? "Nothing in the history so far pointed to this test."
            : "The history so far pointed towards this test.",
      };
    }
    default:
      return {};
  }
}

if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
  registerMockHandler("evaluator", evaluatorMock);
}
