import {
  PatientDemeanourSchema,
  type PatientDemeanour,
  type Persona,
  type Utterance,
} from "@app/shared";
import { z } from "zod";
import { choice, getDecider } from "../decision/index.js";
import { CHOICE_CONFIDENCE_THRESHOLD } from "../evaluation/index.js";
import { getLlm } from "../llm/index.js";

export const MOODS: readonly PatientDemeanour[] = [
  "neutral",
  "worried",
  "scared",
  "inPain",
  "relieved",
  "angry",
];

const MOOD_QUESTION = choice(
  "Given the conversation so far, which facial expression best fits how the patient feels right now? " +
    "Judge only what a person in the room could see and hear: the conversation itself, the patient's baseline emotion and the way they speak. " +
    "Do not infer a diagnosis and do not use medical knowledge about the case.",
  {
    neutral: "Composed and steady; no strong feeling is visible.",
    worried:
      "Concerned or anxious but still controlled: brows pulled up in the middle, tense closed mouth.",
    scared:
      "Frightened by what was just said: raised, pulled-together brows, wide eyes, tense slightly open mouth.",
    inPain:
      "In physical pain or deep distress: squinting, brows drawn, grimace, pale skin.",
    relieved: "Reassured or eased: relaxed brows and a soft, slight smile.",
    angry:
      "Irritated or annoyed, e.g. after being dismissed or treated rudely: lowered, drawn-together brows, narrowed eyes, pressed lips.",
  },
);

const LLM_MOOD_INSTRUCTIONS =
  "You watch a medical training conversation with a simulated patient and decide the patient's facial expression right now. " +
  "Choose exactly one of: neutral, worried, scared, inPain, relieved, angry. " +
  "neutral is composed; worried is concerned but controlled; scared is frightened by what was just said; inPain is physical pain or deep distress; relieved is reassured and eased; angry is irritated or annoyed, for example after being dismissed, rushed or treated rudely. " +
  "Use only the visible conversation, the baseline emotion and the speech style. Never infer or mention a diagnosis, checklist item or hidden medical fact. " +
  "Return a confidence between 0 and 1 that reflects how clear the visible evidence is.";

const LlmMoodSchema = z.object({
  mood: PatientDemeanourSchema,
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

const MAX_CONTEXT_LINES = 6;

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
    previousMood: context.previousMood,
    conversation: context.utterances.slice(-MAX_CONTEXT_LINES).map((utterance) => ({
      speaker: utterance.speaker,
      text: utterance.text,
    })),
  };
}

function isMood(value: string): value is PatientDemeanour {
  return (MOODS as readonly string[]).includes(value);
}

/**
 * Picks the mood the patient should show next. The decider answers one choice
 * question; without a decider, or when it throws, the text LLM answers the same
 * question. Low-confidence answers keep the previous mood. This function never
 * throws, so a failed assessment can never break a reply or a voice call.
 */
export async function assessMood(context: MoodContext): Promise<PatientDemeanour> {
  const state = visibleState(context);
  let decider: ReturnType<typeof getDecider> = null;

  try {
    decider = getDecider();
  } catch (error) {
    console.error("[session] mood decider could not be created", error);
  }

  if (decider) {
    try {
      const answers = await decider.decide(state, { mood: MOOD_QUESTION });
      const answer = answers.mood;

      if (answer.type === "choice" && isMood(answer.choice)) {
        if (answer.confidence < CHOICE_CONFIDENCE_THRESHOLD) {
          console.info(
            `[session] mood answer "${answer.choice}" below confidence ${CHOICE_CONFIDENCE_THRESHOLD}; keeping ${context.previousMood}`,
          );
          return context.previousMood;
        }

        return answer.choice;
      }

      console.warn("[session] mood decision returned no usable choice; keeping the previous mood");
    } catch (error) {
      console.error("[session] mood decision failed, trying the text LLM", error);
    }
  }

  try {
    const result = await getLlm().json(
      [
        { role: "system", content: LLM_MOOD_INSTRUCTIONS },
        { role: "user", content: JSON.stringify(state) },
      ],
      LlmMoodSchema,
      { role: "mood", temperature: 0, maxTokens: 80 },
    );

    if (result.confidence < CHOICE_CONFIDENCE_THRESHOLD) {
      console.info(
        `[session] LLM mood "${result.mood}" below confidence ${CHOICE_CONFIDENCE_THRESHOLD}; keeping ${context.previousMood}`,
      );
      return context.previousMood;
    }

    return result.mood;
  } catch (error) {
    console.error("[session] mood assessment failed; keeping the previous mood", error);
    return context.previousMood;
  }
}
