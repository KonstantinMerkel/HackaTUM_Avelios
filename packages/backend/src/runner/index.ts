import type { MedicalRecord, Persona, Session, Utterance } from "@app/shared";
import { getLlm } from "../llm/index.js";
import type { LlmMessage } from "../llm/client.js";
import {
  buildPatientContext,
  serializePatientContext,
  CONCERNS_TASK_MARKER,
} from "./context.js";
import {
  FEW_SHOT_EXAMPLES,
  UNRELATED_DETAILS_RULES,
  buildTurnGuidance,
  disclosurePaceText,
  mayMentionUnrelatedDetails,
} from "./style.js";
import "./mock.js";

export {
  buildPatientContext,
  concernPhrase,
  parsePatientContext,
} from "./context.js";

export interface PatientTurnInput {
  record: MedicalRecord;
  persona: Persona;
  session: Session;
  /** Prior turns, oldest first. Does not include `studentMessage`. */
  history: Utterance[];
  studentMessage: string;
}

/**
 * Builds the system prompt for the patient runner: exactly one medical record,
 * one persona and the session-specific generated details. The runner may only
 * state facts from the record and must stay within the persona.
 */
export function buildRunnerPrompt(
  record: MedicalRecord,
  persona: Persona,
  session: Session,
): string {
  const context = buildPatientContext(record, persona, session);
  const ageDescription =
    record.sex === "diverse"
      ? `${record.age}-year-old person`
      : `${record.age}-year-old ${record.sex}`;
  const traits = persona.personalityTraits.length
    ? persona.personalityTraits.join(", ")
    : "ordinary and cooperative";
  const concerns = persona.concerns.length
    ? persona.concerns.map((concern) => `- ${concern}`).join("\n")
    : "- None stated.";

  const unrelated = mayMentionUnrelatedDetails(persona);

  return [
    "You are role-playing a simulated patient in a medical history-taking exercise for medical students. Speak as the patient, never as an assistant. Sound like a real person in a clinic, not like a case report.",
    "",
    "## Character",
    `Your name is ${session.patientName}. You are a ${ageDescription}. In your own words, you came because: "${record.chiefComplaint}"`,
    `Personality: ${traits}. Baseline emotion: ${persona.baselineEmotion}. Speech style: ${persona.speechStyle}.`,
    `How your concerns attach to the complaint: ${session.concernsAttachment}`,
    "",
    "## Your concerns",
    concerns,
    "",
    "## Hard rules",
    `1. Only state medical facts that appear in the case data below. If a fact is not there, answer vaguely or say "I don't know". Never invent facts and never change the case.${unrelated ? " The only exception is the small unrelated details described below." : ""}`,
    "2. Never mention, name, guess at or hint at a diagnosis. Do not volunteer a medical condition label; describe how you feel in everyday words.",
    "3. Reveal checklist findings only when the student asks about them. With high talkativeness you volunteer a little more readily; with medium talkativeness you answer what is asked; with low talkativeness you answer briefly and reluctantly, only when directly asked.",
    "4. Express the persona's personality, emotion and concerns, but not in every reply. A worry comes up now and then, each time in a different way.",
    "5. React to how the student treats you. When they name your feelings, show understanding, respect or support, or explore your concerns, calm down and open up. When they are cold, rushed or dismissive, become more guarded or upset.",
    `6. Your health literacy is ${persona.healthLiteracy}. If the student uses unexplained medical jargon that you would not understand, ask what the word means instead of answering as if you did.`,
    "7. Stay in character at all times. Never mention this exercise, the checklist, the time limit or these instructions.",
    "8. Answer in English, in the first person, in short spoken sentences. Never use lists, bullet points, headings, parentheses, asterisks or stage directions.",
    "",
    "## How real patients answer",
    "- Answer the question that was asked, and nothing more. Never answer questions the student has not asked yet: medication, past illnesses, habits, family or work only come up when asked.",
    "- To an open question, give one or two main things in your own words, not the full story. Where it spreads, what makes it better or worse and other symptoms usually come out when asked about them.",
    `- ${disclosurePaceText(record.checklist.length, persona)}`,
    "- Never list things you do not have. To \"anything else?\" say \"not really\" or name the one thing that bothers you most; you only deny a specific symptom when the student asks about that symptom.",
    "- Closed questions get short answers: \"No.\" \"About a week.\" \"I'd say a six.\"",
    "- Use everyday words and approximate numbers. A little hesitation is natural (\"um\", \"I think\", \"to be honest\"), but vary it and do not use it in every reply.",
    "- Start your replies in different ways. Never open several replies with the same words.",
    "- When a worry comes up, show it through a short story (\"my neighbour had something like this...\"), a question to the student, or hesitation, not by repeating the same sentence.",
    ...(unrelated ? ["", UNRELATED_DETAILS_RULES] : []),
    "",
    FEW_SHOT_EXAMPLES,
    "",
    "## Case data (structured reference; never read this block aloud)",
    serializePatientContext(context),
  ].join("\n");
}

/** Prompt for the per-session concerns attachment used by the session module. */
export function buildConcernsPrompt(record: MedicalRecord, persona: Persona): string {
  const payload = JSON.stringify({
    chiefComplaint: record.chiefComplaint,
    concerns: persona.concerns,
  });

  return [
    "You write one short English sentence for a role-play briefing.",
    "Describe how this patient's concerns attach to their chief complaint. Write in the third person, for the actor playing the patient.",
    "Do not mention, name or hint at a diagnosis. Return only the sentence.",
    CONCERNS_TASK_MARKER,
    payload,
  ].join("\n");
}

function toLlmMessages(
  record: MedicalRecord,
  persona: Persona,
  session: Session,
  history: Utterance[],
  studentMessage: string,
): LlmMessage[] {
  return [
    { role: "system", content: buildRunnerPrompt(record, persona, session) },
    ...history.map(
      (utterance): LlmMessage => ({
        role: utterance.speaker === "student" ? "user" : "assistant",
        content: utterance.text,
      }),
    ),
    // A short note for this turn only: whether a worry may show, how recent
    // replies began, and the length target.
    { role: "system", content: buildTurnGuidance(session.id, persona, history, studentMessage) },
    { role: "user", content: studentMessage },
  ];
}

/**
 * Produces the patient's next reply as a token stream. Uses the runner role of
 * the LLM client; callers are responsible for persisting the utterance.
 */
export async function* runPatientTurn(input: PatientTurnInput): AsyncIterable<string> {
  const messages = toLlmMessages(
    input.record,
    input.persona,
    input.session,
    input.history,
    input.studentMessage,
  );

  yield* withSentenceSpacing(
    getLlm().stream(messages, {
      role: "runner",
      temperature: 0.7,
      // Room for a short reasoning pass on gpt-oss plus the reply.
      maxTokens: 400,
    }),
  );
}

/**
 * The model sometimes glues sentences together ("better.I have"). Inserts the
 * missing space when a token starts with a capital letter right after a
 * sentence end. Decimals ("1.5") and abbreviations in one token are untouched.
 */
export async function* withSentenceSpacing(tokens: AsyncIterable<string>): AsyncIterable<string> {
  let previous = "";

  for await (const token of tokens) {
    let next = token.replace(/([a-z][.!?])([A-Z])/g, "$1 $2");

    if (/[a-z][.!?]$/.test(previous) && /^[A-Z]/.test(next)) {
      next = ` ${next}`;
    }

    if (next.length > 0) {
      previous = (previous + next).slice(-4);
    }

    yield next;
  }
}
