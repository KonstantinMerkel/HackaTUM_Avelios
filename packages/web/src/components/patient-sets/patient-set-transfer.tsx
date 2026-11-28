import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DownloadIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { useRef } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { importPatientSets, readBundleFile } from "./queries";
import { useExportPatientSets } from "./use-export-patient-sets";

/**
 * Moves sets between installations as a JSON file. A bundle holds filters, not
 * record ids, so an imported set re-matches whatever library it lands in.
 */
export function PatientSetTransfer({ setCount }: { setCount: number }) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);

  const exportAll = useExportPatientSets();

  const importBundle = useMutation({
    mutationFn: async (file: File) => importPatientSets(await readBundleFile(file)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["patient-sets"] });
    },
  });

  const result = importBundle.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Share sets</CardTitle>
        <CardDescription>
          Export your sets as a file and send it to your cohort, or import a file somebody sent
          you. A set describes what to practise, so it works in any installation. To share just
          one, use its Export button in the list below.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            data-testid="export-patient-sets"
            onClick={() => exportAll.mutate(undefined)}
            disabled={exportAll.isPending || setCount === 0}
          >
            {exportAll.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <DownloadIcon data-icon="inline-start" />
            )}
            Export all {setCount > 0 ? `(${setCount})` : ""}
          </Button>

          <Button
            variant="outline"
            data-testid="import-patient-sets"
            onClick={() => fileInput.current?.click()}
            disabled={importBundle.isPending}
          >
            {importBundle.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <UploadIcon data-icon="inline-start" />
            )}
            Import from file
          </Button>

          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label="Patient set file to import"
            onChange={(event) => {
              const file = event.target.files?.[0];

              importBundle.reset();

              if (file) {
                importBundle.mutate(file);
              }

              // Clear the value so picking the same file again still fires.
              event.target.value = "";
            }}
          />
        </div>

        {setCount === 0 ? (
          <p className="text-xs text-muted-foreground">
            There is nothing to export yet. Make a set first, or import one.
          </p>
        ) : null}

        {importBundle.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{importBundle.error.message}</AlertDescription>
          </Alert>
        ) : null}

        {exportAll.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{exportAll.error.message}</AlertDescription>
          </Alert>
        ) : null}

        {result ? (
          <Alert data-testid="import-result">
            <AlertDescription>
              {result.created > 0
                ? `Imported ${result.created} ${result.created === 1 ? "set" : "sets"}.`
                : "Nothing new to import."}
              {result.duplicates > 0
                ? ` Skipped ${result.duplicates} already here by name: ${result.results
                    .filter((entry) => entry.status === "duplicate")
                    .map((entry) => entry.name)
                    .join(", ")}.`
                : ""}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}
