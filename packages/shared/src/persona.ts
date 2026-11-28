import { z } from "zod";

export const TalkativenessSchema = z.enum(["low", "medium", "high"]);
export type Talkativeness = z.infer<typeof TalkativenessSchema>;

export const HealthLiteracySchema = z.enum(["low", "medium", "high"]);
export type HealthLiteracy = z.infer<typeof HealthLiteracySchema>;

/**
 * How a simulated patient talks. A persona carries no medical facts, no age,
 * no sex and no name; those come from the record or are generated per session.
 */
export const PersonaSchema = z.object({
  id: z.string(),
  personalityTraits: z.array(z.string()),
  baselineEmotion: z.string(),
  talkativeness: TalkativenessSchema,
  healthLiteracy: HealthLiteracySchema,
  speechStyle: z.string(),
  /** Fears or hidden agendas the student should explore with NURSE. */
  concerns: z.array(z.string()),
});
export type Persona = z.infer<typeof PersonaSchema>;

export const NewPersonaSchema = PersonaSchema.omit({ id: true });
export type NewPersona = z.infer<typeof NewPersonaSchema>;
