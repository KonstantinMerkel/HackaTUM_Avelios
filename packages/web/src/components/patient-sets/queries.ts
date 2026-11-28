import {
  ImportPatientSetsResultSchema,
  PatientSetBundleSchema,
  PatientSetFacetsSchema,
  PatientSetPreviewSchema,
  PatientSetSchema,
  PatientSetWithCountSchema,
} from "@app/shared";
import type {
  CreatePatientSetRequest,
  ImportPatientSetsResult,
  PatientSet,
  PatientSetBundle,
  PatientSetFacets,
  PatientSetFilter,
  PatientSetPreview,
  PatientSetWithCount,
} from "@app/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface ErrorResponse {
  status: number;
  json: () => Promise<unknown>;
}

async function readErrorMessage(response: ErrorResponse): Promise<string> {
  try {
    const body = await response.json();

    if (typeof body === "object" && body !== null && "error" in body) {
      const message = (body as { error: unknown }).error;

      if (typeof message === "string" && message.length > 0) {
        return message;
      }
    }
  } catch {
    // Fall back to the status code when the body is not JSON.
  }

  return `Request failed (${response.status})`;
}

export async function fetchPatientSets(): Promise<PatientSetWithCount[]> {
  const response = await api.api["patient-sets"].$get();

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  const body = await response.json();

  return (Array.isArray(body) ? body : []).map((entry) =>
    PatientSetWithCountSchema.parse(entry),
  );
}

export async function fetchPatientSetFacets(): Promise<PatientSetFacets> {
  const response = await api.api["patient-sets"].facets.$get();

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return PatientSetFacetsSchema.parse(await response.json());
}

export async function previewPatientSet(filter: PatientSetFilter): Promise<PatientSetPreview> {
  const response = await api.api["patient-sets"].preview.$post({ json: filter });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return PatientSetPreviewSchema.parse(await response.json());
}

export async function createPatientSet(input: CreatePatientSetRequest): Promise<PatientSet> {
  const response = await api.api["patient-sets"].$post({ json: input });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return PatientSetSchema.parse(await response.json());
}

/** Exports every set, or only the named ones. */
export async function exportPatientSets(ids?: string[]): Promise<PatientSetBundle> {
  const response = await api.api["patient-sets"].export.$get({
    query: ids === undefined ? {} : { id: ids },
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return PatientSetBundleSchema.parse(await response.json());
}

export async function importPatientSets(
  bundle: PatientSetBundle,
): Promise<ImportPatientSetsResult> {
  const response = await api.api["patient-sets"].import.$post({ json: bundle });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return ImportPatientSetsResultSchema.parse(await response.json());
}

/**
 * Reads a bundle from a file the user picked. Anything that is not a patient
 * set bundle is rejected here, so the server never sees it.
 */
export async function readBundleFile(file: File): Promise<PatientSetBundle> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not valid JSON.`);
  }

  const bundle = PatientSetBundleSchema.safeParse(parsed);

  if (!bundle.success) {
    throw new Error(`${file.name} is not a patient set export.`);
  }

  return bundle.data;
}

export const patientSetsQuery = queryOptions({
  queryKey: ["patient-sets"],
  queryFn: fetchPatientSets,
  refetchOnWindowFocus: false,
});

export const patientSetFacetsQuery = queryOptions({
  queryKey: ["patient-set-facets"],
  queryFn: fetchPatientSetFacets,
  refetchOnWindowFocus: false,
});

export const patientSetPreviewQuery = (filter: PatientSetFilter) =>
  queryOptions({
    queryKey: ["patient-set-preview", filter],
    queryFn: () => previewPatientSet(filter),
    refetchOnWindowFocus: false,
  });
