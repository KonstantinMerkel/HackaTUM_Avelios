import {
  CHECKLIST_CATEGORIES,
  type EndReason,
  type FulfillmentPoint,
  type MetricKey,
  type MetricResult,
  type MetricScore,
  type SessionMode,
  type TimeEffectivenessVerdict,
  type TranscriptMarker,
} from "@app/shared";
import type { TranscriptLine } from "./analysis.js";
import type { ChecklistEntry } from "./checklist.js";
import {
  detectConduct,
  gibberishWords,
  meaningfulStudentTurns,
  MIN_EVIDENCE_TURNS,
} from "./conduct.js";
import type { JargonFlag } from "./jargon.js";
import { coverageFromSignals, empathyFromSignals, type SessionSignals } from "./signals.js";

export interface MetricInput {
  mode: SessionMode;
  transcript: TranscriptLine[];
  checklist: ChecklistEntry[];
  signals: SessionSignals;
  durationMs: number;
  expectedDurationMs: number;
  hardLimitMs: number;
  endReason: EndReason;
}

export interface MetricBundle {
  metrics: MetricResult[];
  markers: TranscriptMarker[];
}

const METRIC_LABELS: Record<MetricKey, string> = {
  conversationBalance: "Conversation balance",
  empathy: "Empathy",
  goalDirectedness: "Goal-directedness",
  layComprehensibility: "Lay comprehensibility",
  timeEffectiveness: "Time effectiveness",
};

export function metricLabel(key: MetricKey): string {
  return METRIC_LABELS[key];
}

export function formatScore(score: MetricScore): string {
  return score === null ? "N/A" : `${Math.round(score)}/100`;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function excerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 90 ? `${trimmed.slice(0, 87)}...` : trimmed;
}

function speakingMs(line: TranscriptLine): number {
  return Math.max(0, line.endMs - line.startMs);
}

interface SpeakerBlock {
  speaker: "student" | "patient";
  startMs: number;
  endMs: number;
}

function speakerBlocks(transcript: TranscriptLine[]): SpeakerBlock[] {
  const blocks: SpeakerBlock[] = [];

  for (const line of transcript) {
    const last = blocks.at(-1);

    if (last && last.speaker === line.speaker && line.startMs - last.endMs <= 2000) {
      last.endMs = Math.max(last.endMs, line.endMs);
      continue;
    }

    blocks.push({ speaker: line.speaker, startMs: line.startMs, endMs: line.endMs });
  }

  return blocks;
}

function countInterruptions(transcript: TranscriptLine[]): number {
  let count = 0;

  for (let index = 1; index < transcript.length; index += 1) {
    const previous = transcript[index - 1];
    const current = transcript[index];

    if (
      previous &&
      current &&
      previous.speaker !== current.speaker &&
      current.startMs < previous.endMs
    ) {
      count += 1;
    }
  }

  return count;
}

function buildBalance(input: MetricInput): { metric: MetricResult; markers: TranscriptMarker[] } {
  const studentSpeakingMs = input.transcript
    .filter((line) => line.speaker === "student")
    .reduce((total, line) => total + speakingMs(line), 0);
  const patientSpeakingMs = input.transcript
    .filter((line) => line.speaker === "patient")
    .reduce((total, line) => total + speakingMs(line), 0);
  const totalSpeakingMs = studentSpeakingMs + patientSpeakingMs;
  const studentSharePercent =
    totalSpeakingMs > 0 ? (studentSpeakingMs / totalSpeakingMs) * 100 : 0;

  const interruptionCount = countInterruptions(input.transcript);
  const studentBlocks = speakerBlocks(input.transcript).filter(
    (block) => block.speaker === "student",
  );
  const longestStudentMonologueMs = studentBlocks.reduce(
    (longest, block) => Math.max(longest, block.endMs - block.startMs),
    0,
  );
  const monologueCount = studentBlocks.filter(
    (block) => block.endMs - block.startMs > 30000,
  ).length;

  if (input.mode === "text") {
    return {
      metric: {
        key: "conversationBalance",
        score: null,
        summary: "Conversation balance is only scored in voice mode.",
        details: {
          studentSpeakingMs,
          patientSpeakingMs,
          studentSharePercent: Number(studentSharePercent.toFixed(1)),
          interruptionCount,
          longestStudentMonologueMs,
        },
      },
      markers: [],
    };
  }

  if (totalSpeakingMs === 0) {
    return {
      metric: {
        key: "conversationBalance",
        score: 0,
        summary: "No speaking time was recorded for this session.",
        details: {
          studentSpeakingMs,
          patientSpeakingMs,
          studentSharePercent: 0,
          interruptionCount,
          longestStudentMonologueMs,
        },
      },
      markers: [],
    };
  }

  let score = 100;

  if (studentSharePercent < 30) {
    score -= (30 - studentSharePercent) * 2.5;
  } else if (studentSharePercent > 40) {
    score -= (studentSharePercent - 40) * 2.5;
  }

  score -= interruptionCount * 6;
  score -= monologueCount * 8;

  return {
    metric: {
      key: "conversationBalance",
      score: clampScore(score),
      summary: `You spoke ${Math.round(studentSharePercent)}% of the time (target 30-40%), with ${interruptionCount} interruption(s) and ${monologueCount} long monologue(s).`,
      details: {
        studentSpeakingMs,
        patientSpeakingMs,
        studentSharePercent: Number(studentSharePercent.toFixed(1)),
        interruptionCount,
        longestStudentMonologueMs,
      },
    },
    markers: [],
  };
}

function buildEmpathy(input: MetricInput): { metric: MetricResult; markers: TranscriptMarker[] } {
  const linesById = new Map(input.transcript.map((line) => [line.id, line]));
  const conduct = detectConduct(input.transcript);
  const conductById = new Map(conduct.map((flag) => [flag.utteranceId, flag]));
  const studentTurns = meaningfulStudentTurns(input.transcript);
  const rudeFlags = conduct.filter((flag) => flag.kind === "rude");

  // A rude, dismissive or unrelated reply cannot count as empathy, even when
  // the evaluator was generous about it.
  const opportunities = empathyFromSignals(input.transcript, input.signals).map(
    (opportunity) => {
      const flag =
        opportunity.studentUtteranceId === null
          ? undefined
          : conductById.get(opportunity.studentUtteranceId);

      if (!opportunity.addressed || !flag) {
        return opportunity;
      }

      return { ...opportunity, addressed: false };
    },
  );

  const addressed = opportunities.filter((opportunity) => opportunity.addressed).length;
  const enoughEvidence = studentTurns.length >= MIN_EVIDENCE_TURNS;
  const unrelatedFlags = conduct.filter((flag) => flag.kind !== "rude");
  const markers: TranscriptMarker[] = [];
  let score: number | null;
  let summary: string;

  if (input.signals.empathyFailed) {
    score = 0;
    summary = "Empathy could not be evaluated reliably, so it is scored conservatively.";
  } else if (opportunities.length === 0 && conduct.length === 0) {
    // Like conversation balance in text mode: nothing to measure, so the
    // metric is left out of the communication average instead of guessed.
    score = null;
    summary = "The patient showed no emotion, so empathy is not scored for this conversation.";
  } else if (opportunities.length === 0) {
    // No emotional moment, but rude, dismissive or unrelated turns are
    // evidence against empathy: start neutral and apply the penalties below.
    score = 50;
    summary = "The patient showed no emotion.";
  } else if (!enoughEvidence) {
    score = (addressed / opportunities.length) * 100;
    summary = `You responded to ${addressed} of ${opportunities.length} emotional moment(s), but the conversation was too short to evidence empathy.`;
  } else {
    score = (addressed / opportunities.length) * 100;
    summary = `You responded to ${addressed} of ${opportunities.length} emotional moment(s).`;
  }

  if (score !== null) {
    score = clampScore(score - rudeFlags.length * 20 - unrelatedFlags.length * 10);

    if (rudeFlags.length > 0) {
      score = Math.min(score, 60);
      summary += ` ${rudeFlags.length} rude or dismissive turn(s) were penalised.`;
    } else if (unrelatedFlags.length > 0) {
      score = Math.min(score, 70);
      summary += ` ${unrelatedFlags.length} unrelated or unintelligible turn(s) were penalised.`;
    }

    if (!enoughEvidence && !input.signals.empathyFailed) {
      score = Math.min(score, 30);
    }
  }

  for (const opportunity of opportunities) {
    if (opportunity.addressed && opportunity.studentUtteranceId) {
      const studentLine = linesById.get(opportunity.studentUtteranceId);
      markers.push({
        utteranceId: opportunity.studentUtteranceId,
        metric: "empathy",
        kind: "positive",
        note: studentLine
          ? `Responded to the patient's emotion: "${excerpt(studentLine.text)}"`
          : "Responded to the patient's emotion.",
      });
      continue;
    }

    const patientLine = linesById.get(opportunity.patientUtteranceId);
    markers.push({
      utteranceId: opportunity.patientUtteranceId,
      metric: "empathy",
      kind: "negative",
      note: patientLine
        ? `Missed chance to respond to the patient's emotion: "${excerpt(patientLine.text)}"`
        : "Missed chance to respond to the patient's emotion.",
      uncertain: opportunity.uncertain ? true : undefined,
    });
  }

  for (const flag of conduct) {
    markers.push({
      utteranceId: flag.utteranceId,
      metric: "empathy",
      kind: "negative",
      note: flag.note,
    });
  }

  return {
    metric: {
      key: "empathy",
      score,
      summary,
      details: {
        opportunities: opportunities.length,
        addressed,
        missedOpportunityUtteranceIds: opportunities
          .filter((opportunity) => !opportunity.addressed)
          .map((opportunity) => opportunity.patientUtteranceId),
      },
    },
    markers,
  };
}

const QUESTION_START =
  /^(who|what|when|where|why|how|do|does|did|are|is|was|were|can|could|have|has|had|would|will|any|tell me|describe|walk me)\b/i;

function isQuestion(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.endsWith("?") || QUESTION_START.test(trimmed);
}

const QUESTION_STOP_WORDS = new Set([
  "a",
  "about",
  "an",
  "and",
  "any",
  "are",
  "did",
  "do",
  "does",
  "for",
  "have",
  "has",
  "how",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "the",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "you",
  "your",
]);

function questionTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !QUESTION_STOP_WORDS.has(token)),
  );
}

function isRedundant(previous: Set<string>, current: Set<string>): boolean {
  const smaller = previous.size <= current.size ? previous : current;
  const larger = previous.size <= current.size ? current : previous;

  if (smaller.size === 0) {
    return false;
  }

  let overlap = 0;

  for (const token of smaller) {
    if (larger.has(token)) {
      overlap += 1;
    }
  }

  if (overlap === smaller.size && smaller.size === larger.size) {
    return true;
  }

  if (smaller.size < 2) {
    return false;
  }

  return overlap / smaller.size >= 0.75;
}

function categoryIndex(category: string): number {
  const index = (CHECKLIST_CATEGORIES as readonly string[]).indexOf(category);
  return index === -1 ? CHECKLIST_CATEGORIES.length : index;
}

function buildGoalDirectedness(input: MetricInput): {
  metric: MetricResult;
  markers: TranscriptMarker[];
} {
  const indexById = new Map(input.transcript.map((line, index) => [line.id, index]));
  const studentLines = input.transcript.filter((line) => line.speaker === "student");
  const studentTurns = meaningfulStudentTurns(input.transcript);
  const conduct = detectConduct(input.transcript);
  const conductById = new Map(conduct.map((flag) => [flag.utteranceId, flag]));
  const questions = studentLines.filter((line) => isQuestion(line.text));
  const coverage = coverageFromSignals(input.checklist, input.signals);
  const coveredStudentIds = new Set(
    [...coverage.values()].filter((id): id is string => id !== null),
  );

  const irrelevantIds = new Set(
    questions.filter((line) => conductById.has(line.id)).map((line) => line.id),
  );
  const relevantUtterances = questions.filter(
    (line) => coveredStudentIds.has(line.id) && !irrelevantIds.has(line.id),
  );
  const redundantIds = new Set<string>();
  const tokenSets = questions.map((line) => questionTokens(line.text));

  for (let index = 0; index < questions.length; index += 1) {
    const current = tokenSets[index];
    const line = questions[index];

    if (!current || !line) {
      continue;
    }

    for (let earlier = 0; earlier < index; earlier += 1) {
      const previous = tokenSets[earlier];

      if (previous && isRedundant(previous, current)) {
        redundantIds.add(line.id);
        break;
      }
    }
  }

  const coveredCategories = input.checklist
    .flatMap((entry) => {
      const utteranceId = coverage.get(entry.itemId);
      const index = utteranceId ? indexById.get(utteranceId) : undefined;

      if (index === undefined) {
        return [];
      }

      return [{ index, category: entry.category }];
    })
    .sort((a, b) => a.index - b.index)
    .map((item) => categoryIndex(item.category));

  let goodPairs = 0;
  let pairs = 0;

  for (let index = 1; index < coveredCategories.length; index += 1) {
    const previous = coveredCategories[index - 1];
    const current = coveredCategories[index];

    if (previous === undefined || current === undefined) {
      continue;
    }

    pairs += 1;

    if (current >= previous) {
      goodPairs += 1;
    }
  }

  // A structure score without at least one transition is not evidence of a
  // structured history, so it stays null and contributes nothing.
  const structureScore = pairs > 0 ? Math.round((goodPairs / pairs) * 100) : null;
  const redundancyRate = questions.length > 0 ? redundantIds.size / questions.length : 0;
  const enoughEvidence = studentTurns.length >= MIN_EVIDENCE_TURNS;
  let score: number;

  if (questions.length === 0) {
    score = enoughEvidence ? 10 : 0;
  } else {
    const productiveQuestions = Math.max(1, questions.length - irrelevantIds.size);
    const relevance = relevantUtterances.length / productiveQuestions;
    score =
      0.6 * relevance * 100 +
      0.2 * (100 - redundancyRate * 100) +
      0.2 * (structureScore ?? 0);
    score -= irrelevantIds.size * 20;
  }

  if (!enoughEvidence) {
    score = Math.min(score, 25);
  }

  score = clampScore(score);

  const markers: TranscriptMarker[] = [];

  for (const line of questions) {
    const flag = conductById.get(line.id);

    if (flag) {
      markers.push({
        utteranceId: line.id,
        metric: "goalDirectedness",
        kind: "negative",
        note: flag.note,
      });
      continue;
    }

    if (redundantIds.has(line.id)) {
      markers.push({
        utteranceId: line.id,
        metric: "goalDirectedness",
        kind: "negative",
        note: `Redundant question, it repeats an earlier one: "${excerpt(line.text)}"`,
      });
      continue;
    }

    if (coveredStudentIds.has(line.id)) {
      markers.push({
        utteranceId: line.id,
        metric: "goalDirectedness",
        kind: "positive",
        note: `This question uncovered a checklist finding: "${excerpt(line.text)}"`,
      });
    }
  }

  // Gated coverage stays uncovered. Surface the uncertainty instead of silently
  // dropping the item, but only while no other turn covered it.
  for (const signal of input.signals.uncertain) {
    if (signal.kind !== "coverage" || signal.itemId === undefined) {
      continue;
    }

    if ((coverage.get(signal.itemId) ?? null) !== null) {
      continue;
    }

    const entry = input.checklist.find((item) => item.itemId === signal.itemId);
    markers.push({
      utteranceId: signal.utteranceId,
      metric: "goalDirectedness",
      kind: "negative",
      uncertain: true,
      note: entry
        ? `Could not confirm whether this turn uncovered "${entry.finding}".`
        : `Could not confirm whether this turn uncovered ${signal.itemId}.`,
    });
  }

  return {
    metric: {
      key: "goalDirectedness",
      score,
      summary: `${relevantUtterances.length} of ${questions.length} question(s) uncovered a checklist finding; ${irrelevantIds.size} were unrelated or unintelligible and ${redundantIds.size} were redundant.`,
      details: {
        questionsAsked: questions.length,
        relevantQuestions: relevantUtterances.length,
        redundantQuestionUtteranceIds: [...redundantIds],
        structureScore,
      },
    },
    markers,
  };
}

function sentenceWordCounts(transcript: TranscriptLine[]): number[] {
  const counts: number[] = [];

  for (const line of transcript) {
    if (line.speaker !== "student") {
      continue;
    }

    for (const sentence of line.text.split(/[.!?]+/)) {
      const words = sentence.trim().split(/\s+/).filter(Boolean);

      if (words.length > 0) {
        counts.push(words.length);
      }
    }
  }

  return counts;
}

function buildLayComprehensibility(input: MetricInput): {
  metric: MetricResult;
  markers: TranscriptMarker[];
} {
  const flags = input.signals.jargon;
  const uniqueTerms: { term: string; plainAlternative: string }[] = [];
  const firstFlagByTerm = new Map<string, JargonFlag>();

  for (const flag of flags) {
    if (firstFlagByTerm.has(flag.term)) {
      continue;
    }

    firstFlagByTerm.set(flag.term, flag);
    uniqueTerms.push({ term: flag.term, plainAlternative: flag.plainAlternative });
  }

  const wordCounts = sentenceWordCounts(input.transcript);
  const totalWords = wordCounts.reduce((total, count) => total + count, 0);
  const averageSentenceWords =
    wordCounts.length > 0 ? Number((totalWords / wordCounts.length).toFixed(1)) : 0;

  const gibberishLines = input.transcript.filter(
    (line) => line.speaker === "student" && gibberishWords(line.text).length > 0,
  );
  const gibberishCount = gibberishLines.reduce(
    (total, line) => total + gibberishWords(line.text).length,
    0,
  );
  const studentTurns = meaningfulStudentTurns(input.transcript);

  const jargonPenalty = Math.min(60, uniqueTerms.length * 14);
  const sentencePenalty = Math.max(0, averageSentenceWords - 18) * 2.5;
  const gibberishPenalty = Math.min(60, gibberishCount * 25);
  let score = clampScore(100 - jargonPenalty - sentencePenalty - gibberishPenalty);

  // Language quality needs a sample. A one-word or near-empty conversation
  // cannot show that the student speaks understandably to a patient.
  if (totalWords === 0) {
    score = 0;
  } else if (totalWords < 5) {
    score = Math.min(score, 10);
  } else if (totalWords < 15) {
    score = Math.min(score, 25);
  } else if (totalWords < 30) {
    score = Math.min(score, 60);
  }

  if (studentTurns.length < MIN_EVIDENCE_TURNS) {
    score = Math.min(score, 40);
  }

  if (gibberishCount > 0) {
    score = Math.min(score, 50);
  }

  const readabilityScore = clampScore(100 - Math.max(0, averageSentenceWords - 14) * 5);

  const markers: TranscriptMarker[] = [...firstFlagByTerm.values()].map((flag) => ({
    utteranceId: flag.utteranceId,
    metric: "layComprehensibility",
    kind: "negative",
    note: `Medical jargon "${flag.term}": say "${flag.plainAlternative}" instead.`,
  }));

  for (const line of gibberishLines) {
    markers.push({
      utteranceId: line.id,
      metric: "layComprehensibility",
      kind: "negative",
      note: `This is not a comprehensible sentence for the patient: "${excerpt(line.text)}"`,
    });
  }

  for (const signal of input.signals.uncertain) {
    if (signal.kind !== "jargon") {
      continue;
    }

    markers.push({
      utteranceId: signal.utteranceId,
      metric: "layComprehensibility",
      kind: "negative",
      uncertain: true,
      note: "Could not confirm whether this turn used unexplained medical jargon.",
    });
  }

  const baseSummary =
    uniqueTerms.length === 0
      ? `No unexplained jargon. Average sentence length was ${averageSentenceWords} word(s).`
      : `${uniqueTerms.length} unexplained jargon term(s); average sentence length was ${averageSentenceWords} word(s).`;
  const summary =
    score < 60 && studentTurns.length < MIN_EVIDENCE_TURNS
      ? `${baseSummary} The student said too little to show understandable language.`
      : baseSummary;

  return {
    metric: {
      key: "layComprehensibility",
      score,
      summary,
      details: {
        jargonTerms: uniqueTerms,
        averageSentenceWords,
        readabilityScore,
      },
    },
    markers,
  };
}

/**
 * Coverage per normalised time. The reference line reaches 100% checklist
 * coverage exactly at the expected duration (slope 1 with time measured in
 * expected durations); the score is the student's slope against it, capped at
 * 1. Time is floored at the expected duration, so ending early scores the
 * coverage reached instead of an inflated slope.
 */
export function timeEffectivenessScore(
  coverageFraction: number,
  durationMs: number,
  expectedDurationMs: number,
): number {
  const coverage = Math.min(1, Math.max(0, coverageFraction));
  const normalisedTime = Math.max(1, durationMs / Math.max(1, expectedDurationMs));

  return clampScore(Math.min(1, coverage / normalisedTime) * 100);
}

function scoreTimeEffectiveness(input: MetricInput): {
  score: number;
  verdict: TimeEffectivenessVerdict;
  coveragePercent: number;
} {
  const coverage = coverageFromSignals(input.checklist, input.signals);
  const coveredCount = input.checklist.filter(
    (entry) => (coverage.get(entry.itemId) ?? null) !== null,
  ).length;
  const coverageFraction =
    input.checklist.length > 0 ? coveredCount / input.checklist.length : 0;

  const verdict: TimeEffectivenessVerdict =
    input.endReason === "time_limit"
      ? "time_limit"
      : input.durationMs <= input.expectedDurationMs
        ? "within_expected"
        : "over_expected";
  let score = timeEffectivenessScore(
    coverageFraction,
    input.durationMs,
    input.expectedDurationMs,
  );

  // Fewer than three substantive turns cannot demonstrate good time use.
  if (meaningfulStudentTurns(input.transcript).length < MIN_EVIDENCE_TURNS) {
    score = Math.min(score, 20);
  }

  return { score, verdict, coveragePercent: Math.round(coverageFraction * 100) };
}

function buildTimeEffectiveness(input: MetricInput): {
  metric: MetricResult;
  markers: TranscriptMarker[];
} {
  const { score, verdict, coveragePercent } = scoreTimeEffectiveness(input);
  const pace =
    verdict === "within_expected"
      ? "Finished in good time"
      : verdict === "over_expected"
        ? "Took longer than expected for this case"
        : "Reached the time limit";
  const summary = `${pace} with ${coveragePercent}% of the checklist covered.`;

  return {
    metric: {
      key: "timeEffectiveness",
      score,
      summary,
      details: {
        actualDurationMs: input.durationMs,
        expectedDurationMs: input.expectedDurationMs,
        hardLimitMs: input.hardLimitMs,
        verdict,
        coveragePercent,
      },
    },
    markers: [],
  };
}

export function computeMetrics(input: MetricInput): MetricBundle {
  const balance = buildBalance(input);
  const empathy = buildEmpathy(input);
  const goalDirectedness = buildGoalDirectedness(input);
  const layComprehensibility = buildLayComprehensibility(input);
  const timeEffectiveness = buildTimeEffectiveness(input);

  return {
    metrics: [
      balance.metric,
      empathy.metric,
      goalDirectedness.metric,
      layComprehensibility.metric,
      timeEffectiveness.metric,
    ],
    markers: [
      ...balance.markers,
      ...empathy.markers,
      ...goalDirectedness.markers,
      ...layComprehensibility.markers,
      ...timeEffectiveness.markers,
    ],
  };
}

/**
 * Step curve of cumulative checklist coverage over session time. Every point is
 * the student utterance that uncovered an item; percent never decreases.
 */
export function buildFulfillment(
  checklist: ChecklistEntry[],
  coverage: Map<string, string | null>,
  transcript: TranscriptLine[],
): FulfillmentPoint[] {
  if (checklist.length === 0) {
    return [];
  }

  const indexById = new Map(transcript.map((line, index) => [line.id, index]));

  const covered = checklist
    .flatMap((entry) => {
      const utteranceId = coverage.get(entry.itemId);

      if (!utteranceId) {
        return [];
      }

      const index = indexById.get(utteranceId);
      const line = index === undefined ? undefined : transcript[index];

      if (index === undefined || !line) {
        return [];
      }

      return [{ entry, index, line }];
    })
    .sort((a, b) => a.index - b.index);

  return covered.map(({ entry, line }, position) => ({
    tMs: line.startMs,
    percent: Math.round(((position + 1) / checklist.length) * 100),
    checklistItemId: entry.itemId,
    finding: entry.finding,
  }));
}
