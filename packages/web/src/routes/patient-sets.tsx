import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PatientSetForm } from "@/components/patient-sets/patient-set-form";
import { PatientSetRow } from "@/components/patient-sets/patient-set-row";
import { PatientSetTransfer } from "@/components/patient-sets/patient-set-transfer";
import { patientSetsQuery } from "@/components/patient-sets/queries";

export const Route = createFileRoute("/patient-sets")({
  component: PatientSetsPage,
});

function PatientSetsPage() {
  const sets = useQuery(patientSetsQuery);

  return (
    <div className="flex flex-col gap-6" data-testid="patient-sets-page">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Patient sets</CardTitle>
          <CardDescription className="text-base">
            A patient set is a saved filter over the case library. Anyone can make one and anyone
            can study from it, so a cohort can agree on what to practise together.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            A set narrows which cases come up, not which case comes next: the scheduler still picks
            inside the set, keeps targeting your weak areas and never repeats a conversation. Sets
            stay live, so cases imported later join the sets they match.
          </p>
          <div>
            <Button variant="outline" asChild>
              <Link to="/">
                <ArrowLeftIcon data-icon="inline-start" />
                Back to start
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <PatientSetForm />

      <PatientSetTransfer setCount={sets.data?.length ?? 0} />

      <Card>
        <CardHeader>
          <CardTitle>Saved sets</CardTitle>
          <CardDescription>Case counts update as the library grows.</CardDescription>
        </CardHeader>
        <CardContent>
          {sets.isPending ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : sets.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{sets.error.message}</AlertDescription>
            </Alert>
          ) : sets.data && sets.data.length > 0 ? (
            <ul className="flex flex-col gap-3" data-testid="patient-set-list">
              {sets.data.map((set) => (
                <PatientSetRow key={set.id} set={set} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No patient sets yet. The picker on the start page uses the whole library until you
              make one.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
