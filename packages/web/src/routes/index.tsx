import type { NewPatient, Patient } from "@app/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";

export const Route = createFileRoute("/")({
  component: PatientsPage,
});

const emptyForm = {
  personalityTraits: "",
  preExistingConditions: "",
  medication: "",
  sex: "female" as Patient["sex"],
  problem: "",
};

function toList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function PatientsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(emptyForm);

  const patientsQuery = useQuery({
    queryKey: ["patients"],
    queryFn: async () => {
      const response = await api.api.patients.$get();

      if (!response.ok) {
        throw new Error("Failed to load patients");
      }

      return response.json();
    },
  });

  const createPatient = useMutation({
    mutationFn: async (patient: NewPatient) => {
      const response = await api.api.patients.$post({ json: patient });

      if (!response.ok) {
        throw new Error("Failed to create patient");
      }

      return response.json();
    },
    onSuccess: () => {
      setForm(emptyForm);
      return queryClient.invalidateQueries({ queryKey: ["patients"] });
    },
  });

  const update = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Patients</CardTitle>
          <CardDescription>Simulated patient profiles available for training.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {patientsQuery.isPending ? <p className="text-muted-foreground">Loading...</p> : null}
          {patientsQuery.isError ? (
            <p className="text-destructive">{patientsQuery.error.message}</p>
          ) : null}
          {patientsQuery.data?.length === 0 ? (
            <p className="text-muted-foreground">No patients yet.</p>
          ) : null}
          {patientsQuery.data?.map((patient) => (
            <div key={patient.id} className="rounded-lg border p-3">
              <p className="font-medium">{patient.problem}</p>
              <p className="text-sm text-muted-foreground">
                {patient.sex}, {patient.personalityTraits.join(", ")}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>New patient</CardTitle>
          <CardDescription>Comma-separated values for the list fields.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              createPatient.mutate({
                personalityTraits: toList(form.personalityTraits),
                preExistingConditions: toList(form.preExistingConditions),
                medication: toList(form.medication),
                sex: form.sex,
                problem: form.problem,
              });
            }}
          >
            <label className="grid gap-1 text-sm">
              Personality traits
              <input
                className="rounded-md border bg-background px-3 py-2"
                value={form.personalityTraits}
                onChange={(event) => update("personalityTraits", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Pre-existing conditions
              <input
                className="rounded-md border bg-background px-3 py-2"
                value={form.preExistingConditions}
                onChange={(event) => update("preExistingConditions", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Medication
              <input
                className="rounded-md border bg-background px-3 py-2"
                value={form.medication}
                onChange={(event) => update("medication", event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Sex
              <select
                className="rounded-md border bg-background px-3 py-2"
                value={form.sex}
                onChange={(event) => update("sex", event.target.value)}
              >
                <option value="male">male</option>
                <option value="female">female</option>
                <option value="diverse">diverse</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Problem
              <input
                className="rounded-md border bg-background px-3 py-2"
                required
                value={form.problem}
                onChange={(event) => update("problem", event.target.value)}
              />
            </label>
            <Button type="submit" disabled={createPatient.isPending}>
              {createPatient.isPending ? "Creating..." : "Create patient"}
            </Button>
            {createPatient.isError ? (
              <p className="text-sm text-destructive">{createPatient.error.message}</p>
            ) : null}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
