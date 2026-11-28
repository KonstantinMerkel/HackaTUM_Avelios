import type { DashboardSessionSummary } from "@app/shared";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { formatSessionDate } from "./metrics";

export function SessionList({ sessions }: { sessions: DashboardSessionSummary[] }) {
  return (
    <div data-testid="session-list" className="divide-y">
      {sessions.map((session) => (
        <Link
          key={session.sessionId}
          data-testid="session-list-item"
          to="/session/$sessionId/feedback"
          params={{ sessionId: session.sessionId }}
          className="group flex items-center justify-between gap-4 py-3 transition-colors hover:bg-muted/50"
        >
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">
              {session.diagnosisHiddenTitle}
            </span>
            <span className="block text-xs text-muted-foreground">
              {formatSessionDate(session.startedAt)}
            </span>
          </span>
          {session.overallScore === null ? (
            <Badge variant="outline">Not scored</Badge>
          ) : (
            <Badge variant={session.overallScore < 60 ? "destructive" : "secondary"}>
              {Math.round(session.overallScore)}/100
            </Badge>
          )}
        </Link>
      ))}
    </div>
  );
}
