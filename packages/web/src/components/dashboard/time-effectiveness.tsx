import type { DashboardTimeEffectiveness } from "@app/shared";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatScore } from "./metrics";

const VERDICTS = [
  { key: "within_expected", label: "Finished in good time" },
  { key: "over_expected", label: "Took longer than expected" },
  { key: "time_limit", label: "Reached the time limit" },
] as const;

export function TimeEffectivenessCard({ summary }: { summary: DashboardTimeEffectiveness }) {
  return (
    <Card data-testid="time-effectiveness">
      <CardHeader>
        <CardTitle>Time effectiveness</CardTitle>
        <CardDescription>
          How often you finish within the expected time, across every evaluated session.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-muted/60 p-3">
            <p className="text-xs text-muted-foreground">Average score</p>
            <p className="font-heading text-xl font-semibold">
              {formatScore(summary.averageScore)}
              <span className="text-sm font-normal text-muted-foreground">/100</span>
            </p>
          </div>
          <div className="rounded-lg bg-muted/60 p-3">
            <p className="text-xs text-muted-foreground">Finished within expected time</p>
            <p className="font-heading text-xl font-semibold">
              {summary.withinExpectedPercent === null
                ? "n/a"
                : `${Math.round(summary.withinExpectedPercent)}%`}
            </p>
          </div>
        </div>
        <ul className="flex flex-col gap-1 text-sm">
          {VERDICTS.map(({ key, label }) => (
            <li key={key} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{label}</span>
              <span className="font-medium tabular-nums">{summary.verdictCounts[key]}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
