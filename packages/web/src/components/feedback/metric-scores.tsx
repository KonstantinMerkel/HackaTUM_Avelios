import type { MetricKey, MetricResult } from "@app/shared";
import { cn } from "cn";
import { formatClock } from "@/components/session/time";

export const METRIC_LABELS: Record<MetricKey, string> = {
  conversationBalance: "Conversation balance",
  empathy: "Empathy",
  goalDirectedness: "Goal-directedness",
  layComprehensibility: "Lay comprehensibility",
  timeEffectiveness: "Time effectiveness",
};

const TIME_VERDICT_LABELS = {
  within_expected: "Finished in good time",
  over_expected: "Took longer than expected for this case",
  time_limit: "Reached the time limit",
} as const;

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

export function MetricScores({ metrics, className }: MetricScoresProps) {
  // Conversation balance is voice only. The backend may include it with a null
  // score; hide it whenever there is nothing to show.
  const visibleMetrics = metrics.filter(
    (metric) => metric.key !== "conversationBalance" || metric.score !== null,
  );

  return (
    <section className={cn("flex flex-col gap-3", className)} aria-labelledby="metric-scores-title">
      <h2 id="metric-scores-title" className="font-heading text-lg font-medium">
        Metric scores
      </h2>
      {visibleMetrics.length === 0 ? (
        <p className="text-sm text-muted-foreground">No metric scores are available for this session.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {visibleMetrics.map((metric) => (
            <MetricCard key={metric.key} metric={metric} />
          ))}
        </div>
      )}
    </section>
  );
}

function MetricCard({ metric }: { metric: MetricResult }) {
  return (
    <div
      data-testid="metric-score"
      data-metric={metric.key}
      className="flex flex-col gap-2 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{METRIC_LABELS[metric.key]}</h3>
        <span className={cn("text-2xl leading-none font-semibold tabular-nums", scoreTone(metric.score))}>
          {metric.score === null ? "N/A" : Math.round(metric.score)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn("h-full rounded-full transition-[width]", barTone(metric.score))}
          style={{ width: `${metric.score ?? 0}%` }}
        />
      </div>
      <p className="text-sm text-muted-foreground">{metric.summary}</p>
      <MetricDetails metric={metric} />
    </div>
  );
}

function MetricDetails({ metric }: { metric: MetricResult }) {
  switch (metric.key) {
    case "conversationBalance": {
      const { studentSharePercent, interruptionCount, longestStudentMonologueMs } = metric.details;
      return (
        <p className="text-xs text-muted-foreground">
          You spoke {Math.round(studentSharePercent)}% of the time / {interruptionCount} interruptions
          / longest turn {formatClock(longestStudentMonologueMs)}
        </p>
      );
    }
    case "empathy": {
      const { opportunities, addressed } = metric.details;
      return (
        <p className="text-xs text-muted-foreground">
          {addressed} of {opportunities} emotional moments addressed
        </p>
      );
    }
    case "goalDirectedness": {
      const { questionsAsked, relevantQuestions, redundantQuestionUtteranceIds, structureScore } =
        metric.details;
      return (
        <p className="text-xs text-muted-foreground">
          {relevantQuestions} of {questionsAsked} questions relevant / {redundantQuestionUtteranceIds.length}{" "}
          redundant / structure {structureScore === null ? "N/A" : Math.round(structureScore)}
        </p>
      );
    }
    case "layComprehensibility": {
      const { jargonTerms, averageSentenceWords } = metric.details;
      return (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <p>{averageSentenceWords.toFixed(1)} words per sentence on average</p>
          {jargonTerms.length > 0 ? (
            <p>
              Jargon:{" "}
              {jargonTerms
                .map((term) => `${term.term} (${term.plainAlternative})`)
                .join(", ")}
            </p>
          ) : null}
        </div>
      );
    }
    case "timeEffectiveness": {
      const { actualDurationMs, verdict } = metric.details;
      return (
        <p className="text-xs text-muted-foreground">
          {TIME_VERDICT_LABELS[verdict]} / {formatClock(actualDurationMs)}
        </p>
      );
    }
  }
}
