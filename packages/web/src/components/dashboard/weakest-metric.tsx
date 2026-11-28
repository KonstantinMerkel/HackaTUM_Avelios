import type {
  DashboardSessionSummary,
  DashboardWeakestMetric,
} from "@app/shared";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { UncertainBadge } from "@/components/uncertain-badge";
import {
  METRIC_LABELS,
  formatSessionDate,
} from "./metrics";

const MAX_MARKERS = 5;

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
      <Card data-testid="weakest-metric" className="ring-destructive/20">
        <CardHeader>
          <CardTitle>Focus area</CardTitle>
          <CardDescription>
            Your weakest skill appears here once a session has been evaluated.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const visibleMarkers = metric.markers.slice(0, MAX_MARKERS);
  const hiddenMarkers = metric.markers.length - visibleMarkers.length;

  return (
    <Card data-testid="weakest-metric" className="ring-2 ring-destructive/20">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Focus area: {METRIC_LABELS[metric.key]}
          <Badge variant="destructive">
            {metric.average === null ? "n/a" : `${Math.round(metric.average)}/100`}
          </Badge>
        </CardTitle>
        <CardDescription>
          {visibleMarkers.length > 0
            ? "Transcript moments that pulled your weakest skill down. Open one to review it in context."
            : "This skill is scored from the conversation as a whole, so there are no individual transcript moments to open."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {visibleMarkers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No specific transcript moments were flagged for this skill.
          </p>
        ) : (
          <ul className="space-y-2">
            {visibleMarkers.map((marker, index) => {
              const startedAt = startedAtBySession.get(marker.sessionId);

              return (
                <li key={`${marker.sessionId}-${marker.utteranceId}-${index}`}>
                  <Link
                    to="/session/$sessionId/feedback"
                    params={{ sessionId: marker.sessionId }}
                    search={{ u: marker.utteranceId }}
                    className="group flex items-start justify-between gap-4 rounded-lg border bg-background p-3 text-sm transition-colors hover:bg-muted/50"
                  >
                    <span className="flex items-start gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-destructive" />
                      <span>
                        <span className="block">{marker.note}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {startedAt === undefined ? null : (
                            <span>{formatSessionDate(startedAt)}</span>
                          )}
                          {marker.uncertain ? <UncertainBadge /> : null}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground group-hover:text-foreground">
                      Open moment
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {hiddenMarkers > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {hiddenMarkers} more {hiddenMarkers === 1 ? "moment" : "moments"} in your session history.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
