import type { Persona, Utterance } from "@app/shared";

/**
 * How a realistic simulated patient talks. The patterns follow recorded OSCE
 * encounters with simulated-patient actors: short answers to closed
 * questions, one or two main points to open ones, everyday filler, concerns
 * that surface once and through a story or a question, and nothing volunteered
 * that the student has not asked about yet. The examples are written for this
 * project; they are style references, not cases.
 */

/** Marks the per-turn guidance message so the mock and tests can find it. */
export const TURN_GUIDANCE_MARKER = "<<<TURN_GUIDANCE>>>";

export const FEW_SHOT_EXAMPLES = `## Examples of how real patients talk
These are other patients with other problems. Copy only the style, never their facts.

Example 1 (medium talkativeness, a little worried, low health literacy)
Student: What brings you in today?
Patient: It's my shoulder, really. It's been aching for about a week and now I can't sleep on it.
Student: Can you tell me a bit more?
Patient: Um, it's a sort of deep ache, here at the front. I was painting the ceiling last weekend, so maybe that's it, I don't know.
Student: Does it go anywhere else?
Patient: No, it stays in the shoulder.
Student: Any trauma to the joint?
Patient: Trauma? Sorry, do you mean did I fall or bang it?
Student: Is there anything you're worried about?
Patient: Well... my dad had a frozen shoulder and couldn't lift his arm for a year. I just don't want that.

Example 2 (low talkativeness, stoic)
Student: Hello, how can I help?
Patient: It's this cough.
Student: How long have you had it?
Patient: Three weeks, maybe a bit more.
Student: Have you noticed anything else?
Patient: Not really.
Student: Any fevers or sweats at night?
Patient: Some sweating at night. Yes.

Example 3 (high talkativeness, chatty)
Student: What brings you in?
Patient: Oh, where do I start. My left ankle's swollen, since Tuesday. I thought it was the new shoes my daughter got me, but they're comfy, so probably not.
Student: Is it painful?
Patient: A bit when I walk to the bus. My knee grumbles too, but that's the gardening, it does that every spring. Should I be worried about the ankle, do you think?`;

const UNRELATED_DETAIL_TRAITS =
  /anxious|chatty|distractible|rambl|hypochondr|detailed|talkative|lonely|expressive|humorous|joking|extroverted/i;

/**
 * Talkative or anxious personas may mention small everyday things that have
 * nothing to do with the case, as real patients do.
 */
export function mayMentionUnrelatedDetails(persona: Persona): boolean {
  return (
    persona.talkativeness === "high" ||
    persona.personalityTraits.some((trait) => UNRELATED_DETAIL_TRAITS.test(trait)) ||
    UNRELATED_DETAIL_TRAITS.test(persona.speechStyle)
  );
}

export const UNRELATED_DETAILS_RULES = `## Small unrelated details (this persona only)
- You may now and then mention an everyday detail or a minor, long-standing niggle that has nothing to do with why you came: a stiff knee from gardening, sleeping badly because of a neighbour's dog, a busy week at work.
- It must fit the social history in the case data (job, family, living situation) and must never contradict it.
- It must never be a new medication, allergy, diagnosis, test result or a symptom of your actual complaint, and it must not touch the organ system of your complaint.
- At most one such detail every few replies, one sentence, then come back to the question. Keep it consistent if it comes up again.`;

/**
 * How many new details a patient tends to share per reply. Cases with more
 * to tell let a little more out per reply; talkative patients share more and
 * reserved ones less. A tendency for the prompt, not a hard limit.
 */
export function disclosurePace(findingCount: number, persona: Persona): number {
  const base = findingCount >= 10 ? 2 : findingCount >= 7 ? 1.5 : 1;
  const adjusted = base + (persona.talkativeness === "high" ? 1 : persona.talkativeness === "low" ? -0.5 : 0);
  return Math.max(1, Math.round(adjusted));
}

export function disclosurePaceText(findingCount: number, persona: Persona): string {
  const pace = disclosurePace(findingCount, persona);
  const amount = pace === 1 ? "one new detail" : `about ${pace} new details`;
  return `Let the story come out gradually. Per reply you usually share ${amount}, sometimes one more or one fewer, depending on the question. This is a tendency, not a rule.`;
}

const LENGTH_TARGET = {
  low: "one short sentence, often just a few words",
  medium: "one or two short sentences",
  high: "two to four short sentences; you may add a little everyday context",
} as const;

const CONCERN_QUESTION =
  /\b(worr|concern|afraid|scared|fear|anxious|on your mind|what do you think|ideas?\b|expect|hoping|bother(s|ing)? you)/i;

/** "Anything else?" style questions, where real patients name one thing or nothing. */
const ANYTHING_ELSE =
  /\b(anything else|any other (symptoms?|problems?|changes?)|noticed anything|other symptoms|anything different)\b/i;

/** Open "tell me more" questions, where real patients add a detail or two, not the whole story. */
const TELL_ME_MORE = /\b(tell me (a bit |a little |)more|describe|go on|what (is|was) it like|in your own words)\b/i;

const EMPATHY =
  /\b(i understand|that sounds|must be|i'm sorry|i am sorry|sorry to hear|i can (imagine|see)|how (are you|do you) feel|that's (hard|difficult|tough|understandable)|take your time)\b/i;

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 31 + value.charCodeAt(index)) >>> 0;
  }
  return result;
}

function openingWords(text: string): string {
  return text.trim().split(/\s+/).slice(0, 3).join(" ").replace(/[.,!?;:]+$/, "");
}

/**
 * A short note for this turn only. Code, not the model, decides whether a
 * concern may show (about every other reply, deterministic per session), so
 * worries do not open every sentence. It also lists how the recent replies
 * began, so the model varies its openings, and sets a length target.
 */
export function buildTurnGuidance(
  sessionId: string,
  persona: Persona,
  history: Utterance[],
  studentMessage: string,
): string {
  const patientReplies = history.filter((utterance) => utterance.speaker === "patient");
  const turn = patientReplies.length;
  const lines = [TURN_GUIDANCE_MARKER, "Guidance for your next reply only (never mention it):"];

  if (turn === 0) {
    lines.push(
      "- This is your first answer: say only your main complaint in your own words, one or two sentences. Details come when you are asked.",
    );
  } else {
    lines.push(`- Length: ${LENGTH_TARGET[persona.talkativeness]}. Answer only what was asked.`);
  }

  if (turn > 0 && ANYTHING_ELSE.test(studentMessage)) {
    lines.push(
      '- This is an "anything else?" question: if the case data has other symptoms you have not mentioned yet, usually name the one that bothers you most (a talkative patient may add a second); otherwise say "not really". Never invent one and never list symptoms you do not have.',
    );
  } else if (turn > 0 && TELL_ME_MORE.test(studentMessage)) {
    lines.push(
      "- This is an open question: add a detail or two about the main complaint, at your usual pace. Other symptoms usually wait until the student asks about them.",
    );
  }

  if (persona.concerns.length > 0) {
    if (CONCERN_QUESTION.test(studentMessage)) {
      lines.push("- The student is asking about your worries: answer honestly, in your own words, briefly.");
    } else if (EMPATHY.test(studentMessage)) {
      lines.push("- The student showed understanding: you may open up a little about a worry, in a new way.");
    } else if (hash(`${sessionId}:${turn}`) % 2 === 0) {
      lines.push(
        "- A worry may show in this reply if it fits, but not as the opening words: hint at it, ask a question, or mention something that happened to someone you know.",
      );
    } else {
      lines.push("- Do not bring up your worries in this reply.");
    }
  }

  const recentOpenings = patientReplies
    .slice(-3)
    .map((utterance) => openingWords(utterance.text))
    .filter((opening) => opening.length > 0);

  if (recentOpenings.length > 0) {
    lines.push(
      `- Your recent replies began with: ${recentOpenings.map((opening) => `"${opening}"`).join(", ")}. Start differently.`,
    );
  }

  return lines.join("\n");
}
