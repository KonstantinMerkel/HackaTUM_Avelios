import {
  PatientDemeanourSchema,
  type PatientDemeanour,
  type Persona,
  type Utterance,
} from "@app/shared";
import { z } from "zod";
import { choice, getDecider, type DecisionClient } from "../decision/index.js";
import { getLlm } from "../llm/index.js";

/** The faces the avatar and the stored session can show. */
export const MOODS: readonly PatientDemeanour[] = [
  "neutral",
  "worried",
  "scared",
  "inPain",
  "relieved",
  "angry",
];

/**
 * The mood question adds `hurt`, which has no face of its own: a wounded
 * patient is stored as angry. Keeping it as a separate option stops the model
 * from calling politeness "worried" after a rude student turn.
 */
export type MoodChoice = PatientDemeanour | "hurt";

const MOOD_CHOICES: readonly MoodChoice[] = [...MOODS, "hurt"];

/**
 * The mood question answers on a narrower scale than the evaluation signals
 * (its confidence is roughly the top probability minus 0.05), so a mood keeps
 * the previous face only below 0.5. Do not use this for evaluation signals;
 * they stay on `CHOICE_CONFIDENCE_THRESHOLD`.
 */
const MOOD_CONFIDENCE_THRESHOLD = 0.5;

const MOOD_QUESTION = choice<MoodChoice>(
  "Given the conversation so far, which facial expression best fits how the patient feels right now? " +
    "The patient's words are visible, but the student's words are the strongest evidence of how the patient feels about this conversation: " +
    "if the student is rude, dismissive or gives bad news, the patient reacts to that even if the patient is too polite to say so. " +
    "The expression follows the last thing that happened in the conversation: after the student gives reassurance or good news, a patient whose fear eases shows relief, not fear. " +
    "Do not infer a diagnosis and do not use medical knowledge about the case.",
  {
    neutral: "Composed and steady; no strong feeling is visible.",
    worried:
      "Concerned or anxious but still controlled: brows pulled up in the middle, tense closed mouth.",
    scared:
      "Frightened or shocked by what was just said: raised, pulled-together brows, wide eyes, tense slightly open mouth.",
    inPain:
      "In physical pain or deep distress: squinting, brows drawn, grimace, pale skin.",
    relieved:
      "Reassured or eased, e.g. after reassurance or good news: relaxed brows and a soft, slight smile.",
    angry:
      "Irritated or annoyed, e.g. after being dismissed or treated rudely: lowered, drawn-together brows, narrowed eyes, pressed lips.",
    hurt:
      "Wounded or offended by the student's words: upset, guarded, lowered gaze, lips pressed, but not openly angry.",
  },
);

const LLM_MOOD_INSTRUCTIONS =
  "You watch a medical training conversation with a simulated patient and decide the patient's facial expression right now. " +
  "The patient's words are visible, but the student's words are the strongest evidence of how the patient feels about this conversation: " +
  "if the student is rude, dismissive or gives bad news, the patient reacts to that even if the patient is too polite to say so. " +
  "The expression follows the last thing that happened in the conversation: after the student gives reassurance or good news, a patient whose fear eases shows relief, not fear. " +
  "Choose exactly one mood from: neutral, worried, scared, inPain, relieved, angry, hurt. " +
  "neutral is composed; worried is concerned but controlled; scared is frightened or shocked by what was just said; " +
  "inPain is physical pain or deep distress; relieved is reassured or eased after reassurance or good news; " +
  "angry is irritated or annoyed, for example after being dismissed, rushed or treated rudely; " +
  "hurt is wounded or offended by the student's words, upset and guarded but not openly angry. " +
  "Use only the visible conversation, the baseline emotion and the speech style. Never infer or mention a diagnosis, checklist item or hidden medical fact. " +
  'Reply with a JSON object only, using exactly these keys: {"mood": one of the allowed values, "confidence": a number between 0 and 1 that reflects how clear the visible evidence is}.';

const LLM_MOOD_MAX_TOKENS = 400;
const LLM_MOOD_ATTEMPTS = 2;

const LlmMoodSchema = z.object({
  mood: z.union([PatientDemeanourSchema, z.literal("hurt")]),
  confidence: z.number().min(0).max(1),
});

export interface MoodContext {
  /** Persona style only; the caller must not pass the record or concerns. */
  persona: Persona | null;
  /** The same briefing the student sees before the conversation. */
  briefing: string;
  /** Stored mood, or the baseline-derived mood before the first turn. */
  previousMood: PatientDemeanour;
  /** Visible transcript; only the last few lines are sent. */
  utterances: Array<Pick<Utterance, "speaker" | "text">>;
}

/**
 * What one assessment did, including why a mood did or did not change. The
 * session module keeps these per session so a conversation can be inspected
 * without a browser, and logs a one-line summary of each one.
 */
export interface MoodAssessment {
  /** The mood the assessment ends on; the previous mood when it was kept. */
  mood: PatientDemeanour;
  previousMood: PatientDemeanour;
  /** Who answered: the decider (jev or mock), the text LLM, or nobody. */
  provider: "jev" | "mock" | "llm" | "none";
  /** The mood the answering provider proposed, even when it was rejected. */
  rawChoice?: string;
  confidence?: number;
  /**
   * The value the gate compared: the summed angry/hurt probability when the
   * answer is a negative-affect face, otherwise the top probability, or the
   * confidence when the provider gives no probabilities.
   */
  score?: number;
  outcome:
    | "changed"
    | "same"
    | "kept_low_confidence"
    | "kept_invalid"
    | "kept_error";
  /** Provider or validation error text; never transcript content. */
  error?: string;
  latencyMs: number;
  /** Conversation lines actually sent with the state (at most six). */
  contextLines: number;
  /** The exact state object sent to the provider. */
  state: Record<string, unknown>;
}

const MAX_CONTEXT_LINES = 6;

/**
 * The state sent to a provider. `previousMood` is deliberately absent: it acts
 * as a prior the model tries to confirm, so a worried or scared face would
 * never ease. The gate keeps the previous mood on a low score instead.
 */
function visibleState(context: MoodContext): Record<string, unknown> {
  return {
    role: "mood",
    persona: context.persona
      ? {
          baselineEmotion: context.persona.baselineEmotion,
          personalityTraits: context.persona.personalityTraits,
          speechStyle: context.persona.speechStyle,
          talkativeness: context.persona.talkativeness,
        }
      : null,
    briefing: context.briefing,
    conversation: context.utterances.slice(-MAX_CONTEXT_LINES).map((utterance) => ({
      speaker: utterance.speaker,
      text: utterance.text,
    })),
  };
}

function isMoodChoice(value: string): value is MoodChoice {
  return (MOOD_CHOICES as readonly string[]).includes(value);
}

/** `hurt` has no face, so it is stored and streamed as `angry`. */
function moodFace(choice: MoodChoice): PatientDemeanour {
  return choice === "hurt" ? "angry" : choice;
}

/**
 * Negative affect is split between angry and hurt, so a clear insult can have
 * a lower top probability than 0.5 while the combined face mass is near 1.
 * The mood gate uses that mass; other faces use their own probability. A
 * provider without probabilities falls back to its confidence.
 */
function moodScore(
  choice: MoodChoice,
  probabilities: Record<string, number> | undefined,
  confidence: number,
): number {
  const probability = (mood: MoodChoice): number | undefined => probabilities?.[mood];

  if (choice === "angry" || choice === "hurt") {
    const angry = probability("angry");
    const hurt = probability("hurt");

    if (angry === undefined && hurt === undefined) {
      return confidence;
    }

    return (angry ?? 0) + (hurt ?? 0);
  }

  return probability(choice) ?? confidence;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function settledMood(
  mood: PatientDemeanour,
  previousMood: PatientDemeanour,
): "changed" | "same" {
  return mood === previousMood ? "same" : "changed";
}

/**
 * Asks the text LLM for the mood. A malformed or empty JSON answer is usually
 * transient with reasoning models, so one retry is attempted before giving up.
 */
async function askLlmMood(
  state: Record<string, unknown>,
): Promise<z.infer<typeof LlmMoodSchema>> {
  const messages = [
    { role: "system" as const, content: LLM_MOOD_INSTRUCTIONS },
    { role: "user" as const, content: JSON.stringify(state) },
  ];
  let lastError: unknown;

  for (let attempt = 0; attempt < LLM_MOOD_ATTEMPTS; attempt += 1) {
    try {
      return await getLlm().json(messages, LlmMoodSchema, {
        role: "mood",
        temperature: 0,
        maxTokens: LLM_MOOD_MAX_TOKENS,
      });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

/**
 * Picks the mood the patient should show next and records how it was decided.
 * The decider answers one choice question; without a decider, or when it
 * fails, the text LLM answers the same question. A score below the mood
 * threshold keeps the previous mood. This function never throws, so a failed
 * assessment can never break a reply or a voice call.
 */
export async function assessMoodDetailed(context: MoodContext): Promise<MoodAssessment> {
  const startedAtMs = Date.now();
  const state = visibleState(context);
  const base = {
    previousMood: context.previousMood,
    contextLines: Math.min(context.utterances.length, MAX_CONTEXT_LINES),
    state,
  };
  let decider: DecisionClient | null = null;
  let deciderFailure:
    | {
        outcome: "kept_invalid" | "kept_error";
        error: string;
        rawChoice?: string;
        confidence?: number;
      }
    | undefined;

  try {
    decider = getDecider();
  } catch (error) {
    deciderFailure = { outcome: "kept_error", error: errorMessage(error) };
  }

  if (decider) {
    try {
      const answers = await decider.decide(state, { mood: MOOD_QUESTION });
      const answer = answers.mood;

      if (answer.type === "choice" && isMoodChoice(answer.choice)) {
        const choice = answer.choice;
        const score = moodScore(choice, answer.probabilities, answer.confidence);
        const low = score < MOOD_CONFIDENCE_THRESHOLD;
        const mood = low ? context.previousMood : moodFace(choice);

        return {
          ...base,
          mood,
          provider: decider.provider,
          rawChoice: choice,
          confidence: answer.confidence,
          score,
          outcome: low ? "kept_low_confidence" : settledMood(mood, context.previousMood),
          latencyMs: Date.now() - startedAtMs,
        };
      }

      deciderFailure = {
        outcome: "kept_invalid",
        error: "the decision answer was not a usable choice",
        rawChoice: answer.type === "choice" ? String(answer.choice) : undefined,
        confidence: answer.type === "choice" ? answer.confidence : undefined,
      };
    } catch (error) {
      deciderFailure = { outcome: "kept_error", error: errorMessage(error) };
    }
  }

  try {
    const result = await askLlmMood(state);
    const choice: MoodChoice = result.mood;
    const score = moodScore(choice, undefined, result.confidence);
    const low = score < MOOD_CONFIDENCE_THRESHOLD;
    const mood = low ? context.previousMood : moodFace(choice);

    return {
      ...base,
      mood,
      provider: "llm",
      rawChoice: choice,
      confidence: result.confidence,
      score,
      outcome: low ? "kept_low_confidence" : settledMood(mood, context.previousMood),
      latencyMs: Date.now() - startedAtMs,
    };
  } catch (error) {
    const errors = [deciderFailure?.error, errorMessage(error)].filter(
      (message): message is string => Boolean(message),
    );

    return {
      ...base,
      mood: context.previousMood,
      provider: "none",
      rawChoice: deciderFailure?.rawChoice,
      confidence: deciderFailure?.confidence,
      outcome: deciderFailure?.outcome ?? "kept_error",
      error: errors.join("; "),
      latencyMs: Date.now() - startedAtMs,
    };
  }
}

/**
 * Picks the mood the patient should show next. Thin wrapper around
 * `assessMoodDetailed` for callers that only need the mood.
 */
export async function assessMood(context: MoodContext): Promise<PatientDemeanour> {
  const assessment = await assessMoodDetailed(context);
  return assessment.mood;
}
