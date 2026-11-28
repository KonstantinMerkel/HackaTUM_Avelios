import {
  CHECKLIST_CATEGORIES,
  type FulfillmentPoint,
  type MetricKey,
  type MetricResult,
  type MetricScore,
  type SessionMode,
  type TranscriptMarker,
} from "@app/shared";
import type { EmpathyAnalysis, TranscriptLine } from "./analysis.js";
import type { ChecklistEntry } from "./checklist.js";
import { detectJargon, type JargonFlag } from "./jargon.js";

export interface MetricInput {
  mode: SessionMode;
  transcript: TranscriptLine[];
  checklist: ChecklistEntry[];
  coverage: Map<string, string | null>;
  empathy: EmpathyAnalysis;
  durationMs: number;
  expectedDurationMs: number;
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
  timeManagement: "Time management",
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
  const opportunities = input.empathy.opportunities;
  const addressed = opportunities.filter((opportunity) => opportunity.addressed).length;
  const score = opportunities.length === 0 ? 100 : clampScore((addressed / opportunities.length) * 100);
  const markers: TranscriptMarker[] = [];

  for (const opportunity of opportunities) {
    if (opportunity.addressed && opportunity.studentUtteranceId) {
      const studentLine = linesById.get(opportunity.studentUtteranceId);
      markers.push({
        utteranceId: opportunity.studentUtteranceId,
        metric: "empathy",
        kind: "positive",
        note: studentLine
          ? `Responded to the patient's emotion: "${excerpt(studentLine.text)}"`
          : opportunity.rationale,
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
        : opportunity.rationale,
    });
  }

  return {
    metric: {
      key: "empathy",
      score,
      summary:
        opportunities.length === 0
          ? "The patient showed no strong emotion, so there was nothing to respond to."
          : `You responded to ${addressed} of ${opportunities.length} emotional moment(s).`,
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
  const questions = studentLines.filter((line) => isQuestion(line.text));
  const coveredStudentIds = new Set(
    [...input.coverage.values()].filter((id): id is string => id !== null),
  );

  const relevantUtterances = questions.filter((line) => coveredStudentIds.has(line.id));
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
      const utteranceId = input.coverage.get(entry.itemId);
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

  const structureScore = pairs > 0 ? Math.round((goodPairs / pairs) * 100) : 100;
  const redundancyRate = questions.length > 0 ? redundantIds.size / questions.length : 0;

  let score: number;

  if (questions.length === 0) {
    score = studentLines.length > 0 ? 25 : 0;
  } else {
    const relevance = relevantUtterances.length / questions.length;
    score = clampScore(
      0.5 * relevance * 100 + 0.3 * (100 - redundancyRate * 100) + 0.2 * structureScore,
    );
  }

  const markers: TranscriptMarker[] = [];

  for (const line of questions) {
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

  return {
    metric: {
      key: "goalDirectedness",
      score,
      summary: `${relevantUtterances.length} of ${questions.length} question(s) uncovered a checklist finding; ${redundantIds.size} question(s) were redundant.`,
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
  const flags = detectJargon(input.transcript);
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

  const jargonPenalty = Math.min(60, uniqueTerms.length * 14);
  const sentencePenalty = Math.max(0, averageSentenceWords - 18) * 2.5;
  const score = clampScore(100 - jargonPenalty - sentencePenalty);
  const readabilityScore = clampScore(100 - Math.max(0, averageSentenceWords - 14) * 5);

  const markers: TranscriptMarker[] = [...firstFlagByTerm.values()].map((flag) => ({
    utteranceId: flag.utteranceId,
    metric: "layComprehensibility",
    kind: "negative",
    note: `Medical jargon "${flag.term}": say "${flag.plainAlternative}" instead.`,
  }));

  return {
    metric: {
      key: "layComprehensibility",
      score,
      summary:
        uniqueTerms.length === 0
          ? `No unexplained jargon. Average sentence length was ${averageSentenceWords} word(s).`
          : `${uniqueTerms.length} unexplained jargon term(s); average sentence length was ${averageSentenceWords} word(s).`,
      details: {
        jargonTerms: uniqueTerms,
        averageSentenceWords,
        readabilityScore,
      },
    },
    markers,
  };
}

function coveragePercent(input: MetricInput): number {
  if (input.checklist.length === 0) {
    return 100;
  }

  const covered = input.checklist.filter((entry) => input.coverage.get(entry.itemId) !== null).length;
  return Math.round((covered / input.checklist.length) * 100);
}

function buildTimeManagement(input: MetricInput): {
  metric: MetricResult;
  markers: TranscriptMarker[];
} {
  const covered = coveragePercent(input);
  const ratio = input.expectedDurationMs > 0 ? input.durationMs / input.expectedDurationMs : 1;
  const timeScore =
    ratio < 0.85 ? (ratio / 0.85) * 100 : 100 - (ratio - 0.85) * 60;
  const score =
    input.expectedDurationMs > 0
      ? clampScore(0.6 * Math.max(0, Math.min(100, timeScore)) + 0.4 * covered)
      : covered;

  return {
    metric: {
      key: "timeManagement",
      score,
      summary: `You used ${(input.durationMs / 60000).toFixed(1)} of ${(input.expectedDurationMs / 60000).toFixed(0)} expected minute(s) and covered ${covered}% of the checklist.`,
      details: {
        actualDurationMs: input.durationMs,
        expectedDurationMs: input.expectedDurationMs,
        checklistCoveragePercent: covered,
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
  const timeManagement = buildTimeManagement(input);

  return {
    metrics: [
      balance.metric,
      empathy.metric,
      goalDirectedness.metric,
      layComprehensibility.metric,
      timeManagement.metric,
    ],
    markers: [
      ...balance.markers,
      ...empathy.markers,
      ...goalDirectedness.markers,
      ...layComprehensibility.markers,
      ...timeManagement.markers,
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
