import type { NewPersona } from "@app/shared";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { personas } from "../db/schema.js";
import { personaContentHash } from "./hash.js";
import { pseudonymisePersona } from "./pseudonymise.js";

/** Stable id, so the scheduler can recognise the test persona. */
export const TEST_PERSONA_ID = "test-persona";

/**
 * The only persona offered when TEST=1. Low medical knowledge is the existing
 * `healthLiteracy` field; "serene" falls through `demeanourFromEmotion` to the
 * neutral opening face.
 */
export const TEST_PERSONA: NewPersona = {
  personalityTraits: ["calm", "patient", "cooperative"],
  baselineEmotion: "serene",
  talkativeness: "low",
  healthLiteracy: "low",
  speechStyle: "Speaks calmly and in plain words, asks what medical terms mean",
  concerns: ["Worries about what the symptoms could mean", "Wants to understand the plan before agreeing"],
};

export function isTestMode(): boolean {
  return process.env.TEST === "1";
}

/**
 * Inserts the test persona once and returns its id, reusing an existing row with
 * the same content hash. Called lazily by the scheduler, so TEST=1 works on a
 * database that was already seeded.
 */
export function ensureTestPersona(): string {
  const persona = pseudonymisePersona(TEST_PERSONA);
  const contentHash = personaContentHash(persona);

  const existing = db
    .select({ id: personas.id })
    .from(personas)
    .where(eq(personas.contentHash, contentHash))
    .get();

  if (existing) {
    return existing.id;
  }

  // An older definition of the test persona keeps its id and is updated in place.
  const stale = db
    .select({ id: personas.id })
    .from(personas)
    .where(eq(personas.id, TEST_PERSONA_ID))
    .get();

  if (stale) {
    db.update(personas)
      .set({ contentHash, ...persona })
      .where(eq(personas.id, TEST_PERSONA_ID))
      .run();
    return TEST_PERSONA_ID;
  }

  db.insert(personas)
    .values({ id: TEST_PERSONA_ID, contentHash, ...persona })
    .run();

  return TEST_PERSONA_ID;
}
