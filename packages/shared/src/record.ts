import { z } from "zod";
import { RecordInvestigationSchema } from "./investigation.js";

/**
 * Canonical history-taking categories. Case checklists and the standard
 * checklist should use these labels so dashboard aggregation by category works.
 */
export const CHECKLIST_CATEGORIES = [
  "current complaint",
  "pre-existing conditions",
  "medication",
  "allergies",
  "family history",
  "social history",
  "gynecological/reproductive",
  "review of systems",
] as const;

export const ChecklistCategorySchema = z.enum(CHECKLIST_CATEGORIES);
export type ChecklistCategory = z.infer<typeof ChecklistCategorySchema>;

export const SexSchema = z.enum(["male", "female", "diverse"]);
export type Sex = z.infer<typeof SexSchema>;

export const ComplexitySchema = z.enum(["low", "medium", "high"]);
export type Complexity = z.infer<typeof ComplexitySchema>;

/** Hidden expected duration in minutes for a case of the given complexity. */
export const EXPECTED_DURATION_MINUTES = {
  low: 8,
  medium: 12,
  high: 15,
} as const satisfies Record<Complexity, number>;

export function expectedDurationForComplexity(complexity: Complexity): number {
  return EXPECTED_DURATION_MINUTES[complexity];
}

/** Hard session time limit in minutes for a case of the given complexity. */
export const HARD_LIMIT_MINUTES = {
  low: 12,
  medium: 18,
  high: 23,
} as const satisfies Record<Complexity, number>;

export function hardLimitForComplexity(complexity: Complexity): number {
  return HARD_LIMIT_MINUTES[complexity];
}

export const ChecklistItemSchema = z.object({
  id: z.string(),
  category: z.string(),
  finding: z.string(),
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

/**
 * Everything medically relevant about one simulated patient. The record is
 * independent of the persona: any record can be played by any persona.
 */
export const MedicalRecordSchema = z.object({
  id: z.string(),
  source: z.string(),
  age: z.number().int().min(0).max(130),
  sex: SexSchema,
  chiefComplaint: z.string(),
  historyOfPresentIllness: z.string(),
  preExistingConditions: z.array(z.string()),
  medication: z.array(z.string()),
  allergies: z.array(z.string()),
  familyHistory: z.array(z.string()),
  socialHistory: z.array(z.string()),
  diagnosis: z.string(),
  topics: z.array(z.string()),
  complexity: ComplexitySchema,
  /** Hidden target duration used to score time effectiveness, never shown during a session. */
  expectedDurationMinutes: z.number().int().positive(),
  hardLimitMinutes: z.number().int().positive(),
  briefing: z.string(),
  checklist: z.array(ChecklistItemSchema),
  /** Significant and essential tests of this case; every other test returns a filler. */
  investigations: z.array(RecordInvestigationSchema).default([]),
});
export type MedicalRecord = z.infer<typeof MedicalRecordSchema>;

/** A record as accepted by the import pipeline, before an id is assigned. */
export const NewMedicalRecordSchema = MedicalRecordSchema.omit({ id: true });
export type NewMedicalRecord = z.infer<typeof NewMedicalRecordSchema>;
