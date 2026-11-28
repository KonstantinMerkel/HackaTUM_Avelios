import type { InvestigationVerdict, InvestigationsFeedback } from "@app/shared";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import { formatClock } from "@/components/session/time";

const VERDICT_LABEL: Record<InvestigationVerdict, string> = {
  essential: "Essential",
  abnormal: "Abnormal finding",
  indicated: "Indicated",
  defensible: "Defensible",
  unnecessary: "Unnecessary",
};

const VERDICT_TONE: Record<InvestigationVerdict, string> = {
  essential: "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
  abnormal: "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
  indicated: "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
  defensible: "border-amber-500/40 text-amber-700 dark:text-amber-400",
  unnecessary: "border-destructive/40 text-destructive",
};

/** Short status for the closed section header. */
export function investigationsMeta(value: InvestigationsFeedback | undefined): string {
  if (!value) {
    return "Not recorded for this session";
  }

  const parts = [
    `${value.ordered.length} ordered`,
    value.missed.length === 0 ? "none missed" : `${value.missed.length} missed`,
  ];

  if (value.unnecessaryMinutes > 0) {
    parts.push(`${value.unnecessaryMinutes} min unnecessary`);
  }

  return parts.join(", ");
}

/**
 * Ordered tests with their verdicts, and the essential tests that were not
 * ordered together with the result they would have shown.
 */
export function InvestigationsFeedbackView({ value }: { value: InvestigationsFeedback | undefined }) {
  if (!value) {
    return (
      <p className="text-sm text-muted-foreground">
        This session was evaluated before tests could be ordered.
      </p>
    );
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div data-testid="investigations-ordered" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">
          Ordered tests
          {value.penaltyMinutes > 0 ? (
            <span className="ml-2 font-normal text-muted-foreground">
              {value.penaltyMinutes} min added to the clock
            </span>
          ) : null}
        </h3>
        {value.ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tests were ordered.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {value.ordered.map((entry) => (
              <li key={entry.testId} className="flex flex-col gap-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.name}</span>
                  <Badge
                    variant="outline"
                    data-testid="investigation-verdict"
                    data-verdict={entry.verdict}
                    className={cn("text-[0.65rem]", VERDICT_TONE[entry.verdict])}
                  >
                    {VERDICT_LABEL[entry.verdict]}
                  </Badge>
                  {entry.uncertain ? <UncertainBadge /> : null}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatClock(entry.orderedAtMs)} / +{entry.costMinutes} min
                  </span>
                </div>
                <p className="leading-relaxed">{entry.result}</p>
                <p className="text-xs text-muted-foreground">{entry.reason}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="missed-investigations" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Missed tests</h3>
        {value.missed.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every essential test was ordered.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {value.missed.map((entry) => (
              <li key={entry.testId} data-testid="missed-investigation" className="flex flex-col gap-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.name}</span>
                  <span className="text-xs text-muted-foreground">+{entry.costMinutes} min</span>
                </div>
                <p className="leading-relaxed">
                  <span className="text-muted-foreground">Would have shown: </span>
                  {entry.result}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
