import type { DashboardSessionSummary, DashboardWeakestMetric } from "@app/shared";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import { METRIC_LABELS, formatSessionDate } from "./metrics";

/** The first screen stays short; the rest are counted below the list. */
const MAX_MARKERS = 2;

/**
 * The weakest skill and the transcript moments that pulled it down, each
 * linked to its place in the session feedback.
 */
export function WeakestMetricCard({
  metric,
  sessions,
}: {
  metric: DashboardWeakestMetric | null;
  sessions: DashboardSessionSummary[];
}) {
  const startedAtBySession = new Map(
    sessions.map((session) => [session.sessionId, session.startedAt]),
  );

  if (metric === null) {
    return (
      <section
        data-testid="weakest-metric"
        className="dashboard-panel flex flex-col gap-1 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      >
        <h2 className="font-medium">Focus area</h2>
        <p className="text-sm text-muted-foreground">
          Your weakest skill appears here once a session has been evaluated.
        </p>
      </section>
    );
  }

  const visibleMarkers = metric.markers.slice(0, MAX_MARKERS);
  const hiddenMarkers = metric.markers.length - visibleMarkers.length;

  return (
    <section
      data-testid="weakest-metric"
      className="dashboard-panel flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      style={{ boxShadow: "inset 4px 0 0 var(--destructive), var(--shadow-panel)" }}
    >
      <div className="flex flex-wrap items-center gap-2 pl-1">
        <h2 className="font-medium">Focus area: {METRIC_LABELS[metric.key]}</h2>
        <Badge variant="destructive">
          {metric.average === null ? "n/a" : `${Math.round(metric.average)}/100`}
        </Badge>
      </div>

      {visibleMarkers.length === 0 ? (
        <p className="pl-1 text-sm text-muted-foreground">
          This skill is scored from the conversation as a whole, so there are no single moments to
          open.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {visibleMarkers.map((marker, index) => {
            const startedAt = startedAtBySession.get(marker.sessionId);

            return (
              <li key={`${marker.sessionId}-${marker.utteranceId}-${index}`}>
                <Link
                  to="/session/$sessionId/feedback"
                  params={{ sessionId: marker.sessionId }}
                  search={{ u: marker.utteranceId }}
                  className="group flex items-start justify-between gap-3 rounded-lg border bg-background px-3 py-2 text-sm transition-colors hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="line-clamp-2">{marker.note}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {startedAt === undefined ? null : <span>{formatSessionDate(startedAt)}</span>}
                      {marker.uncertain ? <UncertainBadge /> : null}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground group-hover:text-foreground">
                    Open
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {hiddenMarkers > 0 ? (
        <p className="pl-1 text-xs text-muted-foreground">
          {hiddenMarkers} more {hiddenMarkers === 1 ? "moment" : "moments"} in your session history.
        </p>
      ) : null}
    </section>
  );
}
