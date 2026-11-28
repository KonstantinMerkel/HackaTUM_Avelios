import type { PatientSetBundle } from "@app/shared";
import { useMutation } from "@tanstack/react-query";
import { exportPatientSets } from "./queries";

/** Trimming after the cut keeps a truncated name from ending in a hyphen. */
function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-+|-+$/g, "") || "patient-set"
  );
}

/**
 * A single set travels under its own name, which is what the recipient sees in
 * the download; a bundle of several is dated instead.
 */
export function fileNameFor(bundle: PatientSetBundle): string {
  const only = bundle.sets.length === 1 ? bundle.sets[0] : undefined;

  if (only) {
    return `${slug(only.name)}.json`;
  }

  return `patient-sets-${new Date(bundle.exportedAt).toISOString().slice(0, 10)}.json`;
}

/** Hands the bundle to the browser as a download, then releases the blob URL. */
function downloadBundle(bundle: PatientSetBundle): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");

  link.href = url;
  link.download = fileNameFor(bundle);
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Downloads sets as a bundle file. Called with no ids it exports everything,
 * with ids it exports just those, so one set can be shared on its own.
 */
export function useExportPatientSets() {
  return useMutation({
    mutationFn: (ids?: string[]) => exportPatientSets(ids),
    onSuccess: downloadBundle,
  });
}
