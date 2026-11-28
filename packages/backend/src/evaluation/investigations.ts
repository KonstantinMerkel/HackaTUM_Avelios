import {
  findInvestigation,
  type InvestigationsFeedback,
  type MedicalRecord,
  type MissedInvestigation,
  type OrderedInvestigation,
  type OrderedInvestigationFeedback,
} from "@app/shared";
import { z } from "zod";
import { choice, type DecisionClient } from "../decision/index.js";
import { getLlm } from "../llm/index.js";
import { evaluatorMessages, type TranscriptLine } from "./analysis.js";
import { CHOICE_CONFIDENCE_THRESHOLD } from "./signals.js";

type Indication = "indicated" | "defensible" | "unnecessary";
const INDICATIONS: readonly Indication[] = ["indicated", "defensible", "unnecessary"];

const INDICATION_REASON: Record<Indication, string> = {
  indicated: "Indicated by what the history had shown so far.",
  defensible: "Not clearly needed yet, but a reasonable test at that point.",
  unnecessary: "Not indicated by the history at the time it was ordered.",
};

const IndicationResponseSchema = z.object({
  verdict: z.enum(["indicated", "defensible", "unnecessary"]),
  reason: z.string().min(1),
});

export interface InvestigationContext {
  record: Pick<MedicalRecord, "briefing" | "chiefComplaint" | "diagnosis" | "topics" | "investigations">;
  ordered: OrderedInvestigation[];
  transcript: TranscriptLine[];
}

interface Judgement {
  verdict: Indication;
  reason: string;
  uncertain?: boolean;
}

function stateFor(ctx: InvestigationContext, ordered: OrderedInvestigation) {
  const test = findInvestigation(ordered.testId);

  return {
    role: "investigation",
    test: {
      id: ordered.testId,
      name: ordered.name,
      group: ordered.group,
      keywords: test?.keywords ?? [],
    },
    case: {
      briefing: ctx.record.briefing,
      chiefComplaint: ctx.record.chiefComplaint,
      diagnosis: ctx.record.diagnosis,
      topics: ctx.record.topics,
    },
    // Judge the indication with what the student knew when ordering.
    transcriptBefore: ctx.transcript
      .filter((line) => line.startMs <= ordered.orderedAtMs)
      .map((line) => ({ speaker: line.speaker, text: line.text })),
    earlierTests: ctx.ordered
      .filter((entry) => entry.orderedAtMs < ordered.orderedAtMs && entry.id !== ordered.id)
      .map((entry) => ({ name: entry.name, result: entry.result })),
  };
}

async function judgeWithLlm(state: ReturnType<typeof stateFor>): Promise<Judgement> {
  try {
    const response = await getLlm().json(
      evaluatorMessages(
        "investigation-indication",
        "You judge whether a medical student's test order in a simulated consultation was indicated.",
        'Judge only with the case and the conversation before the order (transcriptBefore) and the earlier test results. "indicated": the history so far points to this test for this case. "defensible": not clearly needed yet but a reasonable, low-cost step. "unnecessary": nothing in the case or history so far justifies it. Explain in one short sentence without naming the diagnosis. Return {"verdict":"indicated"|"defensible"|"unnecessary","reason":"..."}.',
        { task: "investigation-indication", ...state },
      ),
      IndicationResponseSchema,
      { role: "evaluator", temperature: 0 },
    );

    return { verdict: response.verdict, reason: response.reason };
  } catch (error) {
    console.warn(
      `[evaluation] investigation indication could not be judged for ${state.test.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
    // Conservative: not penalised, but marked so the student knows.
    return {
      verdict: "defensible",
      reason: "The indication could not be judged automatically.",
      uncertain: true,
    };
  }
}

/**
 * One decision run per ordered test. A low-confidence or failed answer falls
 * back to the text LLM; without a decider the text LLM judges directly.
 */
async function judge(
  decider: DecisionClient | null,
  state: ReturnType<typeof stateFor>,
): Promise<Judgement> {
  if (decider) {
    try {
      const answers = await decider.decide(state, {
        indication: choice<Indication>(
          "Given the case and only the conversation before the order, was ordering this test indicated?",
          {
            indicated: "The history so far points to this test for this case.",
            defensible: "Not clearly needed yet, but a reasonable low-cost step at this point.",
            unnecessary: "Nothing in the case or the history so far justifies this test.",
          },
        ),
      });
      const answer = answers.indication;
      const verdict = INDICATIONS.find((option) => option === answer?.choice);

      if (verdict && answer.confidence >= CHOICE_CONFIDENCE_THRESHOLD) {
        return { verdict, reason: INDICATION_REASON[verdict] };
      }
    } catch (error) {
      console.warn(
        `[evaluation] decider failed on investigation ${state.test.id}, falling back to the text LLM: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return judgeWithLlm(state);
}

/**
 * Builds the investigations part of the feedback. An ordered test is never
 * unnecessary when the case needs it (essential) or its stored result is
 * abnormal; every other ordered test is judged for its indication. Missed
 * tests are the essential ones that were not ordered.
 */
export async function assessInvestigations(
  ctx: InvestigationContext,
  decider: DecisionClient | null,
): Promise<InvestigationsFeedback> {
  const stored = new Map(ctx.record.investigations.map((entry) => [entry.testId, entry]));

  const ordered = await Promise.all(
    ctx.ordered.map(async (entry): Promise<OrderedInvestigationFeedback> => {
      const known = stored.get(entry.testId);
      const base = {
        testId: entry.testId,
        name: entry.name,
        group: entry.group,
        result: entry.result,
        costMinutes: entry.costMinutes,
        orderedAtMs: entry.orderedAtMs,
        abnormal: known?.abnormal ?? false,
        essential: known?.essential ?? false,
      };

      if (base.essential) {
        return { ...base, verdict: "essential", reason: "This case needs this test." };
      }

      if (base.abnormal) {
        return { ...base, verdict: "abnormal", reason: "The result was abnormal for this case." };
      }

      const judgement = await judge(decider, stateFor(ctx, entry));

      return {
        ...base,
        verdict: judgement.verdict,
        reason: judgement.reason,
        ...(judgement.uncertain ? { uncertain: true } : {}),
      };
    }),
  );

  const orderedIds = new Set(ctx.ordered.map((entry) => entry.testId));
  const missed: MissedInvestigation[] = ctx.record.investigations
    .filter((entry) => entry.essential && !orderedIds.has(entry.testId))
    .flatMap((entry) => {
      const test = findInvestigation(entry.testId);

      return test
        ? [
            {
              testId: entry.testId,
              name: test.name,
              group: test.group,
              result: entry.result,
              abnormal: entry.abnormal,
              costMinutes: test.costMinutes,
            },
          ]
        : [];
    });

  return {
    ordered,
    missed,
    penaltyMinutes: ordered.reduce((sum, entry) => sum + entry.costMinutes, 0),
    unnecessaryMinutes: ordered
      .filter((entry) => entry.verdict === "unnecessary")
      .reduce((sum, entry) => sum + entry.costMinutes, 0),
  };
}
