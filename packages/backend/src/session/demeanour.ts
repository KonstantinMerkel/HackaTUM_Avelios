import type { PatientDemeanour } from "@app/shared";

// Pain is checked first so "anxious and in pain" reads as inPain, which is the
// stronger visual cue, and anger comes before worry so "irritated and anxious"
// does not soften into worry. Only the persona's baseline emotion may influence
// this: record fields would leak the case.
const PAIN = /\b(pain|painful|hurting|hurts|agony|agonising|agonizing|distressed|suffering)\b/i;
const ANGRY =
  /\b(angry|anger|irritated|irritable|annoyed|frustrated|hostile|impatient)\b/i;
const WORRIED =
  /\b(anxious|anxiety|worried|worry|nervous|scared|afraid|fear|fearful|frightened|terrified|panicky|panicked|concerned|uneasy|tense|apprehensive)\b/i;

/** Maps the persona's free-text baseline emotion to the opening demeanour. */
export function demeanourFromEmotion(baselineEmotion: string): PatientDemeanour {
  if (PAIN.test(baselineEmotion)) {
    return "inPain";
  }

  if (ANGRY.test(baselineEmotion)) {
    return "angry";
  }

  if (WORRIED.test(baselineEmotion)) {
    return "worried";
  }

  return "neutral";
}
