import { z } from "zod";

export const PatientSchema = z.object({
  id: z.string(),
  personalityTraits: z.array(z.string()),
  preExistingConditions: z.array(z.string()),
  sex: z.enum(["male", "female", "diverse"]),
  medication: z.array(z.string()),
  problem: z.string(),
});

export type Patient = z.infer<typeof PatientSchema>;

export const NewPatientSchema = PatientSchema.omit({ id: true });

export type NewPatient = z.infer<typeof NewPatientSchema>;
