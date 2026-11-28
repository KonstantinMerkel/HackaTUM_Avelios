import type { PatientSetFilter } from "@app/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircleIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckboxGrid, FacetSection, PillPicker, TopicPicker } from "./facet-controls";
import { createPatientSet, patientSetFacetsQuery, patientSetPreviewQuery } from "./queries";

const EMPTY_FILTER: PatientSetFilter = {
  systems: [],
  topics: [],
  complexity: [],
  checklistCategories: [],
};

function toggle(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((entry) => entry !== value)
    : [...values, value];
}

/**
 * Builds a patient set from the coarse facets a student may see. The filter is
 * previewed live against the library, so the author knows how many cases a set
 * holds before saving it. There is no diagnosis facet on purpose, and the
 * detailed topics, which can come close to one, sit under advanced options.
 */
export function PatientSetForm() {
  const queryClient = useQueryClient();
  const facets = useQuery(patientSetFacetsQuery);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [filter, setFilter] = useState<PatientSetFilter>(EMPTY_FILTER);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const preview = useQuery(patientSetPreviewQuery(filter));

  const save = useMutation({
    mutationFn: createPatientSet,
    onSuccess: async () => {
      setName("");
      setDescription("");
      setFilter(EMPTY_FILTER);
      await queryClient.invalidateQueries({ queryKey: ["patient-sets"] });
    },
  });

  const trimmedName = name.trim();
  const isEmptyFilter =
    filter.systems.length === 0 &&
    filter.topics.length === 0 &&
    filter.complexity.length === 0 &&
    filter.checklistCategories.length === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>New patient set</CardTitle>
        <CardDescription>
          Pick the kinds of cases this set should hold. Leaving a group untouched means it does not
          narrow anything, and the number next to a value is how many cases carry it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="patient-set-name">Name</Label>
            <Input
              id="patient-set-name"
              data-testid="patient-set-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Cardiology block"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="patient-set-description">Description</Label>
            <Input
              id="patient-set-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional note for whoever studies from this set"
            />
          </div>
        </div>

        {facets.isPending ? (
          <p className="text-sm text-muted-foreground">Loading the available case metadata.</p>
        ) : facets.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{facets.error.message}</AlertDescription>
          </Alert>
        ) : facets.data ? (
          <div className="flex flex-col gap-6">
            <FacetSection
              title="Organ systems"
              hint="Cases involving any system you pick."
              testId="facet-systems"
              selectedCount={filter.systems.length}
              onClear={() => setFilter((current) => ({ ...current, systems: [] }))}
            >
              <CheckboxGrid
                options={facets.data.systems}
                selected={filter.systems}
                onToggle={(value) =>
                  setFilter((current) => ({
                    ...current,
                    systems: toggle(current.systems, value) as PatientSetFilter["systems"],
                  }))
                }
              />
            </FacetSection>

            <FacetSection
              title="Complexity"
              hint="How demanding the case is."
              testId="facet-complexity"
              selectedCount={filter.complexity.length}
              onClear={() => setFilter((current) => ({ ...current, complexity: [] }))}
            >
              <PillPicker
                options={facets.data.complexity}
                selected={filter.complexity}
                onToggle={(value) =>
                  setFilter((current) => ({
                    ...current,
                    complexity: toggle(current.complexity, value) as PatientSetFilter["complexity"],
                  }))
                }
              />
            </FacetSection>

            <FacetSection
              title="History areas"
              hint="Cases whose checklist covers any of these."
              testId="facet-categories"
              selectedCount={filter.checklistCategories.length}
              onClear={() => setFilter((current) => ({ ...current, checklistCategories: [] }))}
            >
              <CheckboxGrid
                options={facets.data.checklistCategories}
                selected={filter.checklistCategories}
                onToggle={(value) =>
                  setFilter((current) => ({
                    ...current,
                    checklistCategories: toggle(
                      current.checklistCategories,
                      value,
                    ) as PatientSetFilter["checklistCategories"],
                  }))
                }
              />
            </FacetSection>

            <details
              className="group rounded-md border p-3"
              data-testid="advanced-facets"
              open={advancedOpen}
              onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
            >
              <summary className="cursor-pointer text-sm font-medium">
                Advanced options
                {filter.topics.length > 0 ? (
                  <Badge variant="secondary" className="ml-2">
                    {filter.topics.length} topics
                  </Badge>
                ) : null}
              </summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Detailed topics can give away the diagnosis.
              </p>
              <div className="mt-4">
                <FacetSection
                  title="Topics"
                  hint="Cases carrying any topic you pick."
                  testId="facet-topics"
                  selectedCount={filter.topics.length}
                  onClear={() => setFilter((current) => ({ ...current, topics: [] }))}
                >
                  <TopicPicker
                    options={facets.data.topics}
                    selected={filter.topics}
                    onToggle={(value) =>
                      setFilter((current) => ({ ...current, topics: toggle(current.topics, value) }))
                    }
                  />
                </FacetSection>
              </div>
            </details>
          </div>
        ) : null}

        <div className="flex flex-col gap-2 rounded-md border p-3" data-testid="patient-set-preview">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Matching cases</h3>
            <Badge variant={preview.data?.matchCount === 0 ? "destructive" : "secondary"}>
              {preview.isPending ? "..." : `${preview.data?.matchCount ?? 0} cases`}
            </Badge>
          </div>
          {isEmptyFilter ? (
            <p className="text-xs text-muted-foreground">
              Nothing selected yet, so this set holds the whole library.
            </p>
          ) : null}
          {preview.data && preview.data.samples.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm">
              {preview.data.samples.map((sample, index) => (
                <li key={index} className="flex flex-wrap items-center gap-2">
                  <span>{sample.chiefComplaint}</span>
                  <Badge variant="outline">{sample.complexity}</Badge>
                  {sample.systems.map((system) => (
                    <Badge key={system} variant="secondary">
                      {system}
                    </Badge>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
          {preview.data && preview.data.matchCount === 0 ? (
            <p className="text-xs text-destructive">
              No case matches this combination. Loosen it before saving.
            </p>
          ) : null}
        </div>

        {save.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{save.error.message}</AlertDescription>
          </Alert>
        ) : null}

        <div>
          <Button
            data-testid="save-patient-set"
            onClick={() =>
              save.mutate({
                name: trimmedName,
                filter,
                ...(description.trim() ? { description: description.trim() } : {}),
              })
            }
            disabled={save.isPending || trimmedName.length === 0}
          >
            {save.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <PlusIcon data-icon="inline-start" />
            )}
            Save patient set
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
