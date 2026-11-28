import type {
  DiagnosisMatch,
  EvaluationTrace,
  HealthLiteracy,
  NextStepsCompleteness,
  NextStepsCorrectness,
  RawDecisionAnswer,
} from "@app/shared";
import {
  choice,
  noul,
  type ChoiceAnswer,
  type DecisionClient,
  type DecisionQuestion,
  type NoulAnswer,
  type ScoreAnswer,
} from "../decision/index.js";
import {
  analyseChecklistCoverage,
  analyseEmpathy,
  assessNextSteps,
  compareDiagnosis,
  type TranscriptLine,
} from "./analysis.js";
import type { ChecklistEntry } from "./checklist.js";
import {
  classifyNurseElement,
  classifyTone,
  isDisengaged,
  type NurseElement,
  type Tone,
} from "./conduct.js";
import { ensureEvaluationDecisionMock } from "./decision-mock.js";
import { detectJargon, type JargonFlag } from "./jargon.js";

export type { NurseElement, Tone } from "./conduct.js";

/** Probability above which a noul answer counts as true. */
export const NOUL_TRUE_THRESHOLD = 0.7;
/** Probability below which a noul answer counts as false. */
export const NOUL_FALSE_THRESHOLD = 0.3;
/** Choice answers below this confidence are gated to the conservative option. */
export const CHOICE_CONFIDENCE_THRESHOLD = 0.6;
/** Decision requests in flight at the same time. */
const DECISION_CONCURRENCY = 6;

const TONES: readonly Tone[] = ["empathic", "neutral", "dismissive", "rude", "irrelevant"];
const NURSE_ELEMENTS: readonly NurseElement[] = [
  "naming",
  "understanding",
  "respecting",
  "supporting",
  "exploring",
  "none",
];
const DIAGNOSIS_CHOICES: readonly DiagnosisMatch[] = ["correct", "partial", "incorrect"];

export interface SignalPersona {
  baselineEmotion: string;
  concerns: string[];
  healthLiteracy: HealthLiteracy;
}

/** Everything the signal builders may look at. The hidden diagnosis is here. */
export interface SignalContext {
  transcript: TranscriptLine[];
  checklist: ChecklistEntry[];
  persona: SignalPersona | null;
  briefing: string;
  chiefComplaint: string;
  diagnosis: string;
  suspectedDiagnosis: string | null;
  /** Free-text next steps the student entered, or null. */
  nextSteps: string | null;
}

export interface StudentTurnSignals {
  utteranceId: string;
  tone: Tone;
  nurse: NurseElement;
  /** True when this turn responded to a patient emotion. */
  respondsToEmotion: boolean;
  unexplainedJargon: boolean;
  coveredItemIds: string[];
  confidence: {
    tone: number;
    nurse: number;
    jargon: number;
    coverage: Record<string, number>;
  };
  /** Raw decision answers before gating; decision path only. */
  raw?: Record<string, RawDecisionAnswer>;
}

export interface PatientTurnSignals {
  utteranceId: string;
  isEmotional: boolean;
  confidence: number;
  /** The reply the evaluator attached to this emotion, when it named one. */
  replyUtteranceId?: string | null;
  /** Raw decision answers before gating; decision path only. */
  raw?: Record<string, RawDecisionAnswer>;
}

export type UncertainKind =
  | "tone"
  | "nurse"
  | "jargon"
  | "coverage"
  | "emotion"
  | "diagnosis";

/** A signal that fell inside the confidence band instead of being decided. */
export interface UncertainSignal {
  kind: UncertainKind;
  utteranceId: string;
  itemId?: string;
  confidence: number;
  note: string;
}

export interface DiagnosisSignals {
  match: DiagnosisMatch;
  explanation: string;
  confidence: number;
}

export interface NextStepsSignals {
  correctness: NextStepsCorrectness;
  completeness: NextStepsCompleteness;
  explanation: string;
  confidence: number;
}

/**
 * Provider-neutral evaluation signals. `metrics.ts` derives coverage, empathy
 * and markers from this shape only, so the decision model and the text LLM can
 * be compared and swapped.
 */
export interface SessionSignals {
  provider: "jev" | "llm";
  student: StudentTurnSignals[];
  patient: PatientTurnSignals[];
  diagnosis: DiagnosisSignals | null;
  /** Next-steps judgement; null or absent when none were entered. */
  nextSteps?: NextStepsSignals | null;
  jargon: JargonFlag[];
  uncertain: UncertainSignal[];
  /** True when the empathy pass failed and scoring must stay conservative. */
  empathyFailed?: boolean;
}

export interface EmotionOpportunity {
  patientUtteranceId: string;
  studentUtteranceId: string | null;
  addressed: boolean;
  uncertain: boolean;
}

const TONE_CRITERIA: Record<Tone, string | null> = {
  empathic:
    "The reply names, understands, respects, supports or explores a feeling or concern the patient expressed.",
  neutral:
    "A factual, businesslike reply: a history question, a clarification or a short acknowledgement with no emotional response.",
  dismissive:
    "The reply brushes the patient off, minimises or rushes the concern, or changes the topic instead of responding.",
  rude: "The reply is hostile, insulting, mocking or openly impatient toward the patient.",
  irrelevant:
    "The reply is unrelated to the consultation, unintelligible or nonsense (small talk, hobbies, keyboard mashing).",
};

const NURSE_CRITERIA: Record<NurseElement, string | null> = {
  naming: "Names the emotion or concern the patient is showing.",
  understanding: "Shows that the student understands how the patient feels.",
  respecting: "Acknowledges the patient's perspective, thanks them or validates their view.",
  supporting: "Reassures, offers partnership or gives the patient time.",
  exploring: "Asks about the feeling or concern itself.",
  none: "No NURSE element is used.",
};

const BOOLEAN_CRITERIA = {
  true: "The evidence supports this clearly.",
  false: "The evidence does not support this, or the opposite is true.",
};

function personaSummary(persona: SignalPersona | null): unknown {
  return persona === null
    ? null
    : { healthLiteracy: persona.healthLiteracy, concerns: persona.concerns };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }

  return Math.max(0, Math.min(1, value));
}

interface BooleanDecision {
  value: boolean;
  certain: boolean;
  confidence: number;
}

/** Applies the noul thresholds. Uncertain answers take the conservative value. */
function readBoolean(probability: number | undefined): BooleanDecision {
  const value = clamp01(probability ?? 0.5);

  if (value > NOUL_TRUE_THRESHOLD) {
    return { value: true, certain: true, confidence: value };
  }

  if (value < NOUL_FALSE_THRESHOLD) {
    return { value: false, certain: true, confidence: 1 - value };
  }

  return { value: false, certain: false, confidence: Math.max(value, 1 - value) };
}

type Answers = Record<string, NoulAnswer | ChoiceAnswer<string> | ScoreAnswer>;

/** Copies the answers into the stored trace shape, dropping score legends. */
function rawAnswers(answers: Answers): Record<string, RawDecisionAnswer> {
  const raw: Record<string, RawDecisionAnswer> = {};

  for (const [id, answer] of Object.entries(answers)) {
    if (answer.type === "noul") {
      raw[id] = { type: "noul", noul: clamp01(answer.noul) };
    } else if (answer.type === "choice") {
      raw[id] = {
        type: "choice",
        choice: answer.choice,
        probabilities: { ...answer.probabilities },
        confidence: clamp01(answer.confidence),
      };
    } else {
      raw[id] = {
        type: "score",
        score: answer.score,
        probabilities: { ...answer.probabilities },
        confidence: clamp01(answer.confidence),
      };
    }
  }

  return raw;
}

/** The stored per-turn trace of a session's signals. */
export function traceFromSignals(signals: SessionSignals): EvaluationTrace {
  return {
    provider: signals.provider,
    student: signals.student,
    patient: signals.patient,
    uncertain: signals.uncertain,
    empathyFailed: signals.empathyFailed,
  };
}

function readNoul(answers: Answers, id: string): number | undefined {
  const answer = answers[id];
  return answer?.type === "noul" ? clamp01(answer.noul) : undefined;
}

function readChoice<K extends string>(
  answers: Answers,
  id: string,
  options: readonly K[],
): { value: K; confidence: number; probabilities: Partial<Record<K, number>> } | undefined {
  const answer = answers[id];

  if (!answer || answer.type !== "choice") {
    return undefined;
  }

  const value = options.find((option) => option === answer.choice);

  if (value === undefined) {
    return undefined;
  }

  const probabilities: Partial<Record<K, number>> = {};

  for (const option of options) {
    const probability = answer.probabilities[option];

    if (typeof probability === "number") {
      probabilities[option] = clamp01(probability);
    }
  }

  return { value, confidence: clamp01(answer.confidence), probabilities };
}

/**
 * Gates the NURSE choice. A reply that combines elements (an apology that
 * also offers support) splits the probability between them, so no single
 * element may reach the threshold although "responds to the emotion" clearly
 * does. When the top element is unsure, the summed mass of all elements other
 * than "none" decides, and the most likely element is kept as the label.
 */
export function gateNurse(
  answer: { value: NurseElement; confidence: number; probabilities: Partial<Record<NurseElement, number>> } | undefined,
): { nurse: NurseElement; certain: boolean; confidence: number } {
  if (!answer) {
    return { nurse: "none", certain: false, confidence: 0.5 };
  }

  if (answer.confidence >= CHOICE_CONFIDENCE_THRESHOLD) {
    return { nurse: answer.value, certain: true, confidence: answer.confidence };
  }

  let responsiveMass = 0;
  let best: { element: NurseElement; probability: number } | undefined;

  for (const element of NURSE_ELEMENTS) {
    if (element === "none") {
      continue;
    }

    const probability = answer.probabilities[element] ?? 0;
    responsiveMass += probability;

    if (!best || probability > best.probability) {
      best = { element, probability };
    }
  }

  responsiveMass = clamp01(responsiveMass);

  if (best && best.probability > 0 && responsiveMass >= CHOICE_CONFIDENCE_THRESHOLD) {
    return { nurse: best.element, certain: true, confidence: responsiveMass };
  }

  return { nurse: "none", certain: false, confidence: answer.confidence };
}

function nearestLine(
  transcript: TranscriptLine[],
  index: number,
  speaker: "student" | "patient",
  direction: -1 | 1,
): TranscriptLine | undefined {
  for (let cursor = index + direction; cursor >= 0 && cursor < transcript.length; cursor += direction) {
    const line = transcript[cursor];

    if (line?.speaker === speaker) {
      return line;
    }
  }

  return undefined;
}

/** Small ordered-concurrency helper; keeps decision traffic off the provider's rate limit. */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  const run = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];

      if (item === undefined) {
        continue;
      }

      results[index] = await worker(item, index);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => run()),
  );

  return results;
}

/**
 * Reads the signals from the text LLM path. It reuses the existing coverage and
 * empathy analyses and fills the provider-neutral per-turn fields with the
 * deterministic conduct and jargon rules, so scoring behaves exactly as before.
 */
export async function fromLlm(ctx: SignalContext): Promise<SessionSignals> {
  const { transcript, checklist, persona } = ctx;

  const coverage =
    checklist.length > 0
      ? await analyseChecklistCoverage(checklist, transcript)
      : new Map<string, string | null>();

  const empathy =
    persona && transcript.length > 0
      ? await analyseEmpathy(
          { baselineEmotion: persona.baselineEmotion, concerns: persona.concerns },
          transcript,
        )
      : { opportunities: [] };

  const jargon = detectJargon(transcript);
  const jargonByLine = new Map<string, boolean>();

  for (const flag of jargon) {
    jargonByLine.set(flag.utteranceId, true);
  }

  const coveredByLine = new Map<string, string[]>();

  for (const [itemId, utteranceId] of coverage) {
    if (utteranceId === null) {
      continue;
    }

    const list = coveredByLine.get(utteranceId) ?? [];
    list.push(itemId);
    coveredByLine.set(utteranceId, list);
  }

  const student = transcript
    .filter((line) => line.speaker === "student")
    .map<StudentTurnSignals>((line) => {
      const nurse = classifyNurseElement(line.text);

      return {
        utteranceId: line.id,
        tone: classifyTone(line.text),
        nurse,
        respondsToEmotion: !isDisengaged(line.text) && nurse !== "none",
        unexplainedJargon: jargonByLine.get(line.id) ?? false,
        coveredItemIds: coveredByLine.get(line.id) ?? [],
        confidence: { tone: 1, nurse: 1, jargon: 1, coverage: {} },
      };
    });

  const studentById = new Map(student.map((signal) => [signal.utteranceId, signal]));
  const indexById = new Map(transcript.map((line, index) => [line.id, index]));
  const opportunityByPatient = new Map(
    empathy.opportunities.map((opportunity) => [opportunity.patientUtteranceId, opportunity]),
  );

  const patient = transcript
    .filter((line) => line.speaker === "patient")
    .map<PatientTurnSignals>((line) => {
      const opportunity = opportunityByPatient.get(line.id);

      if (!opportunity) {
        return { utteranceId: line.id, isEmotional: false, confidence: 1 };
      }

      if (opportunity.addressed && opportunity.studentUtteranceId) {
        const reply = studentById.get(opportunity.studentUtteranceId);

        if (reply) {
          reply.respondsToEmotion = true;
        }
      }

      return {
        utteranceId: line.id,
        isEmotional: true,
        confidence: 1,
        replyUtteranceId:
          opportunity.studentUtteranceId ??
          nearestLine(transcript, indexById.get(line.id) ?? -1, "student", 1)?.id ??
          null,
      };
    });

  const diagnosis = ctx.suspectedDiagnosis
    ? await compareDiagnosis(ctx.suspectedDiagnosis, ctx.diagnosis)
    : null;
  const nextSteps = ctx.nextSteps ? await assessNextStepsWithLlm(ctx) : null;

  return {
    provider: "llm",
    student,
    patient,
    diagnosis: diagnosis
      ? {
          match: diagnosis.match,
          explanation: diagnosis.explanation,
          confidence: 1,
        }
      : null,
    nextSteps,
    jargon,
    uncertain: [],
    empathyFailed: "failed" in empathy && empathy.failed === true,
  };
}

function coverageQuestion(item: ChecklistEntry): DecisionQuestion {
  return noul(
    {
      question: `Does this exchange ask about or reveal the checklist finding "${item.finding}" (${item.category})? A patient answer counts only when it answers the student's turn.`,
      item: {
        itemId: item.itemId,
        source: item.source,
        category: item.category,
        finding: item.finding,
      },
    },
    {
      true: "The student asked about the finding, or the patient revealed it in direct answer to this student turn.",
      false: "Neither the student's turn nor the patient's answer touches the finding.",
    },
  );
}

type DecisionJob =
  | { kind: "student"; index: number }
  | { kind: "patient"; index: number }
  | { kind: "diagnosis" }
  | { kind: "next-steps" };

type DecisionOutcome =
  | {
      kind: "student";
      index: number;
      signals: StudentTurnSignals;
      uncertain: UncertainSignal[];
      jargon: JargonFlag[];
    }
  | { kind: "patient"; index: number; signals: PatientTurnSignals; uncertain: UncertainSignal[] }
  | { kind: "diagnosis"; diagnosis: NonNullable<SessionSignals["diagnosis"]> }
  | { kind: "next-steps"; nextSteps: NextStepsSignals };

async function decideStudentTurn(
  decider: DecisionClient,
  ctx: SignalContext,
  index: number,
): Promise<Extract<DecisionOutcome, { kind: "student" }>> {
  const line = ctx.transcript[index];

  if (!line) {
    throw new Error("Student turn index out of range");
  }

  const questions: Record<string, DecisionQuestion> = {
    tone: choice<Tone>(
      "How does the student's reply come across toward this patient?",
      TONE_CRITERIA,
    ),
    nurse: choice<NurseElement>(
      "Which NURSE element, if any, does the student's reply use to respond to the patient?",
      NURSE_CRITERIA,
    ),
    unexplainedJargon: noul(
      "Does the student use a medical term that a lay patient would not understand and fail to explain it in plain words in the same turn?",
      {
        true: "An unexplained medical term is used.",
        false: "No unexplained medical term is used, or the term is explained in plain words.",
      },
    ),
  };

  for (const item of ctx.checklist) {
    questions[`covers:${item.itemId}`] = coverageQuestion(item);
  }

  const answers: Answers = await decider.decide(
    {
      role: "student-turn",
      case: { briefing: ctx.briefing, chiefComplaint: ctx.chiefComplaint },
      persona: personaSummary(ctx.persona),
      patientBefore: nearestLine(ctx.transcript, index, "patient", -1)?.text ?? null,
      studentTurn: { id: line.id, text: line.text },
      patientAfter: nearestLine(ctx.transcript, index, "patient", 1)?.text ?? null,
    },
    questions,
  );

  const uncertain: UncertainSignal[] = [];
  const toneAnswer = readChoice(answers, "tone", TONES);
  const toneCertain = toneAnswer !== undefined && toneAnswer.confidence >= CHOICE_CONFIDENCE_THRESHOLD;
  const tone = toneCertain && toneAnswer ? toneAnswer.value : "neutral";
  const toneConfidence = toneAnswer?.confidence ?? 0.5;

  if (!toneCertain) {
    uncertain.push({
      kind: "tone",
      utteranceId: line.id,
      confidence: toneConfidence,
      note: `The tone of this turn could not be judged reliably (confidence ${toneConfidence.toFixed(2)}).`,
    });
  }

  const {
    nurse,
    certain: nurseCertain,
    confidence: nurseConfidence,
  } = gateNurse(readChoice(answers, "nurse", NURSE_ELEMENTS));

  if (!nurseCertain) {
    uncertain.push({
      kind: "nurse",
      utteranceId: line.id,
      confidence: nurseConfidence,
      note: `Whether this reply responded to the patient could not be judged reliably (confidence ${nurseConfidence.toFixed(2)}).`,
    });
  }

  const jargonDecision = readBoolean(readNoul(answers, "unexplainedJargon"));

  if (!jargonDecision.certain) {
    uncertain.push({
      kind: "jargon",
      utteranceId: line.id,
      confidence: jargonDecision.confidence,
      note: "Whether this turn used unexplained medical jargon could not be judged reliably.",
    });
  }

  const coveredItemIds: string[] = [];
  const coverageConfidence: Record<string, number> = {};

  for (const item of ctx.checklist) {
    const probability = readNoul(answers, `covers:${item.itemId}`);
    const decision = readBoolean(probability);
    coverageConfidence[item.itemId] = decision.confidence;

    if (decision.certain && decision.value) {
      coveredItemIds.push(item.itemId);
      continue;
    }

    if (!decision.certain) {
      uncertain.push({
        kind: "coverage",
        utteranceId: line.id,
        itemId: item.itemId,
        confidence: decision.confidence,
        note: `Whether this turn uncovered "${item.finding}" could not be judged reliably.`,
      });
    }
  }

  const jargon =
    jargonDecision.certain && jargonDecision.value
      ? detectJargon([line])
      : [];

  if (jargonDecision.certain && jargonDecision.value && jargon.length === 0) {
    // The decision model flagged wording the local dictionary does not know.
    jargon.push({
      utteranceId: line.id,
      term: "unexplained medical term",
      plainAlternative: "plain everyday words",
    });
  }

  const signals: StudentTurnSignals = {
    utteranceId: line.id,
    tone,
    nurse,
    respondsToEmotion:
      nurse !== "none" &&
      tone !== "rude" &&
      tone !== "dismissive" &&
      tone !== "irrelevant",
    unexplainedJargon: jargonDecision.certain && jargonDecision.value,
    coveredItemIds,
    confidence: {
      tone: toneConfidence,
      nurse: nurseConfidence,
      jargon: jargonDecision.confidence,
      coverage: coverageConfidence,
    },
    raw: rawAnswers(answers),
  };

  return { kind: "student", index, signals, uncertain, jargon };
}

async function decidePatientTurn(
  decider: DecisionClient,
  ctx: SignalContext,
  index: number,
): Promise<Extract<DecisionOutcome, { kind: "patient" }>> {
  const line = ctx.transcript[index];

  if (!line) {
    throw new Error("Patient turn index out of range");
  }

  const answers: Answers = await decider.decide(
    {
      role: "patient-turn",
      case: { briefing: ctx.briefing, chiefComplaint: ctx.chiefComplaint },
      persona: personaSummary(ctx.persona),
      studentBefore: nearestLine(ctx.transcript, index, "student", -1)?.text ?? null,
      patientTurn: { id: line.id, text: line.text },
    },
    {
      isEmotional: noul(
        "Does this patient turn express an emotion or a personal concern? Fear, worry, sadness, frustration or a concern about what the illness means for their life count. A plain symptom description, a factual answer to a history question or small talk does not.",
        {
          true: "The patient expresses fear, worry, sadness, frustration or a personal concern.",
          false: "The turn is a plain symptom description, a factual answer or small talk.",
        },
      ),
    },
  );

  const decision = readBoolean(readNoul(answers, "isEmotional"));
  const uncertain: UncertainSignal[] = [];

  if (!decision.certain) {
    uncertain.push({
      kind: "emotion",
      utteranceId: line.id,
      confidence: decision.confidence,
      note: "Whether the patient showed emotion here could not be judged reliably.",
    });
  }

  return {
    kind: "patient",
    index,
    signals: {
      utteranceId: line.id,
      isEmotional: decision.value,
      confidence: decision.confidence,
      raw: rawAnswers(answers),
    },
    uncertain,
  };
}

const CORRECTNESS_CHOICES: readonly NextStepsCorrectness[] = ["correct", "partial", "incorrect"];

const NEXT_STEPS_CORRECTNESS_TEXT: Record<NextStepsCorrectness, string> = {
  correct: "All proposed steps fit this case",
  partial: "Some proposed steps are not needed for this case",
  incorrect: "Most proposed steps are not needed or not appropriate for this case",
};

const NEXT_STEPS_COMPLETENESS_TEXT: Record<NextStepsCompleteness, string> = {
  complete: "the key steps are covered.",
  partial: "some key steps are missing.",
  incomplete: "most key steps are missing.",
};
const COMPLETENESS_CHOICES: readonly NextStepsCompleteness[] = ["complete", "partial", "incomplete"];

async function assessNextStepsWithLlm(ctx: SignalContext): Promise<NextStepsSignals> {
  const result = await assessNextSteps(ctx.nextSteps?.trim() ?? "", {
    briefing: ctx.briefing,
    chiefComplaint: ctx.chiefComplaint,
    diagnosis: ctx.diagnosis,
  });
  return { ...result, confidence: 1 };
}

/**
 * Two separate decision runs on the student's next steps: one asks whether
 * they are correct (nothing unnecessary or harmful), one whether they are
 * complete (key steps covered). If either answer is not confident enough, the
 * text LLM judges both in one request.
 */
async function decideNextSteps(
  decider: DecisionClient,
  ctx: SignalContext,
): Promise<Extract<DecisionOutcome, { kind: "next-steps" }>> {
  const steps = ctx.nextSteps?.trim() ?? "";
  const state = (aspect: "correct" | "complete") => ({
    role: "next-steps",
    aspect,
    steps,
    case: { briefing: ctx.briefing, chiefComplaint: ctx.chiefComplaint, diagnosis: ctx.diagnosis },
    suspectedDiagnosis: ctx.suspectedDiagnosis,
  });

  const [correctAnswers, completeAnswers] = await Promise.all([
    decider.decide(state("correct"), {
      correctness: choice<NextStepsCorrectness>(
        "Are the student's proposed next steps appropriate for this case, without unnecessary, low-yield or harmful investigations or treatments?",
        {
          correct: "Every step is appropriate for this case; nothing unnecessary or harmful.",
          partial: "Mostly appropriate, but includes some unnecessary or low-yield steps.",
          incorrect: "Mostly inappropriate, unnecessary or harmful, or a shotgun list of tests.",
        },
      ),
    }),
    decider.decide(state("complete"), {
      completeness: choice<NextStepsCompleteness>(
        "Do the student's proposed next steps cover the key investigations and immediate management this case needs?",
        {
          complete: "Covers the key investigations and immediate management.",
          partial: "Covers some key steps but misses important ones.",
          incomplete: "Misses most of the key steps.",
        },
      ),
    }),
  ]);

  const correctness = readChoice(correctAnswers, "correctness", CORRECTNESS_CHOICES);
  const completeness = readChoice(completeAnswers, "completeness", COMPLETENESS_CHOICES);

  if (
    correctness &&
    completeness &&
    correctness.confidence >= CHOICE_CONFIDENCE_THRESHOLD &&
    completeness.confidence >= CHOICE_CONFIDENCE_THRESHOLD
  ) {
    return {
      kind: "next-steps",
      nextSteps: {
        correctness: correctness.value,
        completeness: completeness.value,
        explanation: `${NEXT_STEPS_CORRECTNESS_TEXT[correctness.value]}; ${NEXT_STEPS_COMPLETENESS_TEXT[completeness.value]}`,
        confidence: Math.min(correctness.confidence, completeness.confidence),
      },
    };
  }

  return { kind: "next-steps", nextSteps: await assessNextStepsWithLlm(ctx) };
}

async function decideDiagnosis(
  decider: DecisionClient,
  ctx: SignalContext,
): Promise<Extract<DecisionOutcome, { kind: "diagnosis" }>> {
  const suspected = ctx.suspectedDiagnosis?.trim() ?? "";
  const answers: Answers = await decider.decide(
    {
      role: "diagnosis",
      suspected,
      actual: ctx.diagnosis,
      chiefComplaint: ctx.chiefComplaint,
    },
    {
      diagnosis: choice<DiagnosisMatch>(
        "How close is the student's suspected diagnosis to the hidden case diagnosis?",
        {
          correct: "Names the same condition; synonyms count.",
          partial: "Related but imprecise or incomplete.",
          incorrect: "A different condition.",
        },
      ),
    },
  );

  const answer = readChoice(answers, "diagnosis", DIAGNOSIS_CHOICES);

  if (answer && answer.confidence >= CHOICE_CONFIDENCE_THRESHOLD) {
    return {
      kind: "diagnosis",
      diagnosis: {
        match: answer.value,
        explanation: `The suspected diagnosis "${suspected}" is a ${answer.value} match for "${ctx.diagnosis}".`,
        confidence: answer.confidence,
      },
    };
  }

  // A diagnosis comparison is a single cheap request, so gating falls back to it.
  const comparison = await compareDiagnosis(suspected, ctx.diagnosis);

  return {
    kind: "diagnosis",
    diagnosis: { match: comparison.match, explanation: comparison.explanation, confidence: 1 },
  };
}

/**
 * Builds typed decision questions for the whole session. One request per
 * student turn (tone, NURSE element, jargon and every checklist item), one per
 * patient turn (emotion) and one for the diagnosis, with a small concurrency
 * limit. The hidden diagnosis only appears in the diagnosis request.
 */
export async function fromDecider(
  decider: DecisionClient,
  ctx: SignalContext,
): Promise<SessionSignals> {
  ensureEvaluationDecisionMock();

  const jobs: DecisionJob[] = ctx.transcript.map((line, index) =>
    line.speaker === "student"
      ? { kind: "student", index }
      : { kind: "patient", index },
  );

  if (ctx.suspectedDiagnosis && ctx.suspectedDiagnosis.trim().length > 0) {
    jobs.push({ kind: "diagnosis" });
  }

  if (ctx.nextSteps && ctx.nextSteps.trim().length > 0) {
    jobs.push({ kind: "next-steps" });
  }

  const outcomes = await mapLimit(jobs, DECISION_CONCURRENCY, async (job) => {
    switch (job.kind) {
      case "student":
        return decideStudentTurn(decider, ctx, job.index);
      case "patient":
        return decidePatientTurn(decider, ctx, job.index);
      case "diagnosis":
        return decideDiagnosis(decider, ctx);
      case "next-steps":
        return decideNextSteps(decider, ctx);
    }
  });

  const student: StudentTurnSignals[] = [];
  const patient: PatientTurnSignals[] = [];
  const uncertain: UncertainSignal[] = [];
  const jargon: JargonFlag[] = [];
  let diagnosis: SessionSignals["diagnosis"] = null;
  let nextSteps: NextStepsSignals | null = null;

  for (const outcome of outcomes) {
    switch (outcome.kind) {
      case "student":
        student.push(outcome.signals);
        uncertain.push(...outcome.uncertain);
        jargon.push(...outcome.jargon);
        break;
      case "patient":
        patient.push(outcome.signals);
        uncertain.push(...outcome.uncertain);
        break;
      case "diagnosis":
        diagnosis = outcome.diagnosis;
        break;
      case "next-steps":
        nextSteps = outcome.nextSteps;
        break;
    }
  }

  return { provider: "jev", student, patient, diagnosis, nextSteps, jargon, uncertain };
}

/** Coverage map derived from signals; the first covering turn wins. */
export function coverageFromSignals(
  checklist: ChecklistEntry[],
  signals: SessionSignals,
): Map<string, string | null> {
  const coverage = new Map<string, string | null>(
    checklist.map((item) => [item.itemId, null]),
  );

  for (const turn of signals.student) {
    for (const itemId of turn.coveredItemIds) {
      if ((coverage.get(itemId) ?? null) === null) {
        coverage.set(itemId, turn.utteranceId);
      }
    }
  }

  return coverage;
}

function uncertainFor(
  signals: SessionSignals,
  kinds: readonly UncertainKind[],
  utteranceId: string,
): boolean {
  return signals.uncertain.some(
    (signal) => signal.utteranceId === utteranceId && kinds.includes(signal.kind),
  );
}

/**
 * Emotional moments and whether the next student reply addressed them. A
 * patient who had the last word gets no opportunity, so ending the session is
 * not punished.
 */
export function empathyFromSignals(
  transcript: TranscriptLine[],
  signals: SessionSignals,
): EmotionOpportunity[] {
  const indexById = new Map(transcript.map((line, index) => [line.id, index]));
  const studentById = new Map(signals.student.map((turn) => [turn.utteranceId, turn]));
  const opportunities: EmotionOpportunity[] = [];

  for (const patient of signals.patient) {
    if (!patient.isEmotional) {
      continue;
    }

    const patientIndex = indexById.get(patient.utteranceId);

    if (patientIndex === undefined) {
      continue;
    }

    const replyId =
      patient.replyUtteranceId ?? nearestLine(transcript, patientIndex, "student", 1)?.id ?? null;

    if (replyId === null) {
      continue;
    }

    const reply = studentById.get(replyId);
    const addressed = reply?.respondsToEmotion ?? false;
    const uncertain =
      uncertainFor(signals, ["emotion"], patient.utteranceId) ||
      (addressed ? false : uncertainFor(signals, ["tone", "nurse"], replyId));

    opportunities.push({
      patientUtteranceId: patient.utteranceId,
      studentUtteranceId: addressed ? replyId : null,
      addressed,
      uncertain,
    });
  }

  return opportunities;
}
