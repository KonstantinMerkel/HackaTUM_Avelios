import { z } from "zod";
import { OrganSystemSchema } from "./organ-system.js";
import { ChecklistCategorySchema, ComplexitySchema } from "./record.js";

/**
 * A coarse filter over case metadata. An empty facet matches everything, so an
 * empty filter is the whole library. Within a facet the selected values are
 * alternatives; across facets every non-empty facet must match.
 *
 * The filter deliberately exposes only metadata a student may see before a
 * session. There is no diagnosis facet: picking cases by diagnosis would remove
 * the diagnostic work the training is about.
 *
 * `systems` (broad organ systems) is the default scope. `topics` are the
 * record's detailed tags, offered as an advanced option because some of them
 * come close to naming the diagnosis. Filters saved before systems existed
 * simply have no systems facet.
 */
export const PatientSetFilterSchema = z.object({
  systems: z.array(OrganSystemSchema).default([]),
  topics: z.array(z.string().min(1)).default([]),
  complexity: z.array(ComplexitySchema).default([]),
  checklistCategories: z.array(ChecklistCategorySchema).default([]),
});
export type PatientSetFilter = z.infer<typeof PatientSetFilterSchema>;

/**
 * A named, saved filter. Sets are shared by everyone using the app: there are
 * no accounts, so a set has no owner and anyone may study from any set.
 */
export const PatientSetSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  description: z.string().optional(),
  filter: PatientSetFilterSchema,
  createdAt: z.number().int(),
});
export type PatientSet = z.infer<typeof PatientSetSchema>;

export const CreatePatientSetRequestSchema = PatientSetSchema.omit({
  id: true,
  createdAt: true,
});
export type CreatePatientSetRequest = z.infer<typeof CreatePatientSetRequestSchema>;

/** A set plus how many records currently match it. Counts are computed on read. */
export const PatientSetWithCountSchema = PatientSetSchema.extend({
  matchCount: z.number().int().nonnegative(),
});
export type PatientSetWithCount = z.infer<typeof PatientSetWithCountSchema>;

/**
 * One matching case as shown while building a set. Carries no diagnosis, no
 * checklist and no detailed topics, so previewing a set cannot spoil the cases it contains.
 */
export const PatientSetPreviewSampleSchema = z.object({
  chiefComplaint: z.string(),
  /** Broad systems only: detailed topics could name the diagnosis. */
  systems: z.array(OrganSystemSchema),
  complexity: ComplexitySchema,
});
export type PatientSetPreviewSample = z.infer<typeof PatientSetPreviewSampleSchema>;

export const PatientSetPreviewSchema = z.object({
  matchCount: z.number().int().nonnegative(),
  samples: z.array(PatientSetPreviewSampleSchema).max(5),
});
export type PatientSetPreview = z.infer<typeof PatientSetPreviewSchema>;

/**
 * One selectable filter value with the number of records carrying it, so the
 * set editor can show how much a choice actually covers.
 */
export const PatientSetFacetValueSchema = z.object({
  value: z.string(),
  count: z.number().int().nonnegative(),
});
export type PatientSetFacetValue = z.infer<typeof PatientSetFacetValueSchema>;

/** The values a filter can be built from, for the set editor. */
export const PatientSetFacetsSchema = z.object({
  systems: z.array(PatientSetFacetValueSchema),
  topics: z.array(PatientSetFacetValueSchema),
  complexity: z.array(PatientSetFacetValueSchema),
  checklistCategories: z.array(PatientSetFacetValueSchema),
});
export type PatientSetFacets = z.infer<typeof PatientSetFacetsSchema>;

/**
 * Marker for an exported file, so an import can tell a patient-set bundle from
 * any other JSON before it tries to read it.
 */
export const PATIENT_SET_BUNDLE_KIND = "colloquium-patient-sets";
export const PATIENT_SET_BUNDLE_VERSION = 1;

/**
 * The shape written by export and accepted by import. A bundle carries filters
 * rather than record ids, so it stays meaningful in another installation whose
 * library differs: each set re-matches against whatever cases exist there.
 */
export const PatientSetBundleSchema = z.object({
  kind: z.literal(PATIENT_SET_BUNDLE_KIND),
  version: z.literal(PATIENT_SET_BUNDLE_VERSION),
  exportedAt: z.number().int(),
  sets: z.array(CreatePatientSetRequestSchema),
});
export type PatientSetBundle = z.infer<typeof PatientSetBundleSchema>;

/**
 * Which sets to export. No id exports everything; ids may repeat the parameter
 * to export a chosen few.
 */
export const ExportPatientSetsQuerySchema = z.object({
  id: z.union([z.string(), z.array(z.string())]).optional(),
});
export type ExportPatientSetsQuery = z.infer<typeof ExportPatientSetsQuerySchema>;

/** Per-set outcome of an import. Names already in use are skipped, not merged. */
export const ImportPatientSetResultSchema = z.object({
  name: z.string(),
  status: z.enum(["created", "duplicate"]),
});
export type ImportPatientSetResult = z.infer<typeof ImportPatientSetResultSchema>;

export const ImportPatientSetsResultSchema = z.object({
  created: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  results: z.array(ImportPatientSetResultSchema),
});
export type ImportPatientSetsResult = z.infer<typeof ImportPatientSetsResultSchema>;
