import { z } from "zod";
import { ComplexitySchema } from "./record.js";
import { DecisionLevelSchema, SessionOutcomeSchema } from "./score.js";

/**
 * One medical record on the 2D case map. Coordinates come from a projection
 * of the record embeddings and are scaled to [-1, 1]. The map never exposes a
 * diagnosis or checklist, only the record's topics, so unplayed cases are not
 * spoiled.
 */
export const CaseMapPointSchema = z.object({
  recordId: z.string(),
  x: z.number(),
  y: z.number(),
  /** Display group derived from the record's topics, e.g. "Heart and lungs". */
  group: z.string(),
  topics: z.array(z.string()),
  complexity: ComplexitySchema,
  /** Sessions played on this record, most recent first. */
  sessions: z.array(
    z.object({
      sessionId: z.string(),
      startedAt: z.number().int(),
      status: z.enum(["active", "ended"]),
      /** Diagnostic outcome once scored, null while active or pending. */
      outcome: SessionOutcomeSchema.nullable(),
      /** Diagnosis plus next steps as a traffic light; drives the colour. */
      decisionLevel: DecisionLevelSchema.nullable(),
    }),
  ),
});
export type CaseMapPoint = z.infer<typeof CaseMapPointSchema>;

/**
 * A region the scheduler currently focuses on: a cluster of weak patterns in
 * the embedding space, placed on the map near the records it pulls towards.
 */
export const CaseMapFocusSchema = z.object({
  x: z.number(),
  y: z.number(),
  /** Spread of the region in map units. */
  radius: z.number().nonnegative(),
  /** Share of the draw probability, 0 to 1. */
  share: z.number().min(0).max(1),
  /** The weak patterns in this cluster, e.g. "topic:acute chest pain". */
  patterns: z.array(z.string()),
});
export type CaseMapFocus = z.infer<typeof CaseMapFocusSchema>;

/** A label placed at the centre of a display group. */
export const CaseMapGroupLabelSchema = z.object({
  group: z.string(),
  x: z.number(),
  y: z.number(),
  count: z.number().int().nonnegative(),
});
export type CaseMapGroupLabel = z.infer<typeof CaseMapGroupLabelSchema>;

export const CaseMapSchema = z.object({
  /** Embedding model that produced the coordinates, or null when not ready. */
  model: z.string().nullable(),
  points: z.array(CaseMapPointSchema),
  focus: z.array(CaseMapFocusSchema),
  groups: z.array(CaseMapGroupLabelSchema),
  /** "latent" with weak clusters, "exploration" before any weak pattern exists. */
  mode: z.enum(["latent", "exploration", "unavailable"]),
  /** Silhouette score of the chosen clustering, null for k = 1. */
  silhouette: z.number().nullable(),
});
export type CaseMap = z.infer<typeof CaseMapSchema>;
