import type { PatientSetWithCount } from "@app/shared";
import { DownloadIcon, LoaderCircleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useExportPatientSets } from "./use-export-patient-sets";

/**
 * One saved set. Carries its own export action so a single set can be shared
 * on its own, downloaded under its own name.
 */
export function PatientSetRow({ set }: { set: PatientSetWithCount }) {
  const exportOne = useExportPatientSets();
  const facetValues = [
    ...set.filter.systems,
    ...set.filter.topics,
    ...set.filter.complexity,
    ...set.filter.checklistCategories,
  ];

  return (
    <li
      data-testid="patient-set-list-item"
      className="flex flex-col gap-2 rounded-md border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{set.name}</span>
        <div className="flex items-center gap-2">
          <Badge variant={set.matchCount === 0 ? "destructive" : "secondary"}>
            {set.matchCount} cases
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            data-testid="export-patient-set"
            aria-label={`Export ${set.name}`}
            onClick={() => exportOne.mutate([set.id])}
            disabled={exportOne.isPending}
          >
            {exportOne.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <DownloadIcon data-icon="inline-start" />
            )}
            Export
          </Button>
        </div>
      </div>

      {set.description ? (
        <p className="text-sm text-muted-foreground">{set.description}</p>
      ) : null}

      {facetValues.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {facetValues.map((value) => (
            <Badge key={value} variant="outline">
              {value}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No filter, so this set is the whole library.</p>
      )}

      {exportOne.isError ? (
        <p className="text-xs text-destructive">{exportOne.error.message}</p>
      ) : null}
    </li>
  );
}
