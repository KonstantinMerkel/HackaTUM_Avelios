import { z } from "zod";

export const ImportStatusSchema = z.enum(["created", "duplicate"]);
export type ImportStatus = z.infer<typeof ImportStatusSchema>;

export const ImportRecordResultSchema = z.object({
  status: ImportStatusSchema,
  recordId: z.string(),
});
export type ImportRecordResult = z.infer<typeof ImportRecordResultSchema>;

export const ImportPdfResultSchema = ImportRecordResultSchema;
export type ImportPdfResult = z.infer<typeof ImportPdfResultSchema>;

export const ImportPersonaResultSchema = z.object({
  status: ImportStatusSchema,
  personaId: z.string(),
});
export type ImportPersonaResult = z.infer<typeof ImportPersonaResultSchema>;

export const ImportStatsSchema = z.object({
  records: z.number().int().nonnegative(),
  personas: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
});
export type ImportStats = z.infer<typeof ImportStatsSchema>;
