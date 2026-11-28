import type { MetricKey, MetricResult } from "@app/shared";
import { cn } from "cn";

export const METRIC_LABELS: Record<MetricKey, string> = {
  conversationBalance: "Conversation balance",
  empathy: "Empathy",
  goalDirectedness: "Goal-directedness",
  layComprehensibility: "Lay comprehensibility",
  timeEffectiveness: "Time effectiveness",
};

function scoreTone(score: number | null): string {
  if (score === null) {
    return "text-muted-foreground";
  }

  if (score >= 75) {
    return "text-emerald-600 dark:text-emerald-400";
  }

  if (score >= 50) {
    return "text-amber-600 dark:text-amber-400";
  }

  return "text-destructive";
}

function barTone(score: number | null): string {
  if (score === null) {
    return "bg-muted-foreground/30";
  }

  if (score >= 75) {
    return "bg-emerald-500";
  }

  if (score >= 50) {
    return "bg-amber-500";
  }

  return "bg-destructive";
}

export interface MetricScoresProps {
  metrics: MetricResult[];
  className?: string;
}

/** All skill scores as compact rows: name, bar, score and a one-line summary. */
export function MetricScores({ metrics, className }: MetricScoresProps) {
  // Conversation balance is voice only. The backend may include it with a null
  // score; hide it whenever there is nothing to show.
  const visibleMetrics = metrics.filter(
    (metric) => metric.key !== "conversationBalance" || metric.score !== null,
  );

  return (
    <section
      className={cn("flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10", className)}
      aria-labelledby="metric-scores-title"
    >
      <h2 id="metric-scores-title" className="font-medium">
        Communication skills
      </h2>
      {visibleMetrics.length === 0 ? (
        <p className="text-sm text-muted-foreground">No metric scores are available for this session.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visibleMetrics.map((metric) => (
            <MetricRow key={metric.key} metric={metric} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MetricRow({ metric }: { metric: MetricResult }) {
  return (
    <li data-testid="metric-score" data-metric={metric.key} className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-3">
        <h3 className="w-40 shrink-0 truncate font-medium">{METRIC_LABELS[metric.key]}</h3>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn("h-full rounded-full transition-[width]", barTone(metric.score))}
            style={{ width: `${metric.score ?? 0}%` }}
          />
        </div>
        <span className={cn("w-10 text-right text-lg leading-none font-semibold tabular-nums", scoreTone(metric.score))}>
          {metric.score === null ? "N/A" : Math.round(metric.score)}
        </span>
      </div>
      <p className="line-clamp-1 text-xs text-muted-foreground" title={metric.summary}>
        {metric.summary}
      </p>
    </li>
  );
}
