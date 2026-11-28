import type { DashboardSessionSummary } from "@app/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { DECISION_COLOR, decisionSummary } from "../outcome";
import { ScoreBreakdown } from "../score-breakdown";
import { SlideReveal } from "../slide-reveal";
import { formatSessionDate } from "./metrics";

function SessionRow({ session }: { session: DashboardSessionSummary }) {
  const [open, setOpen] = useState(false);
  const score = session.score;

  const title = (
    <Link
      data-testid="session-list-item"
      to="/session/$sessionId/feedback"
      params={{ sessionId: session.sessionId }}
      className="min-w-0 flex-1 rounded-md transition-colors hover:bg-muted/50"
    >
      <span className="block truncate text-sm font-medium">{session.diagnosisHiddenTitle}</span>
      <span className="block text-xs text-muted-foreground">{formatSessionDate(session.startedAt)}</span>
    </Link>
  );

  if (score === null) {
    return (
      <div className="flex items-center justify-between gap-4 py-3">
        {title}
        <Badge variant="outline">Not scored</Badge>
      </div>
    );
  }

  const color = DECISION_COLOR[score.decisionLevel];

  return (
    <SlideReveal
      open={open}
      onOpenChange={setOpen}
      fit="front"
      className="py-3"
      front={
        <div className="flex items-center justify-between gap-4">
          {title}
          <button
            type="button"
            data-testid="session-score"
            data-outcome={score.outcome}
            data-decision={score.decisionLevel}
            aria-expanded={open}
            title={`${decisionSummary(score)}. Show score parts.`}
            onClick={() => setOpen(true)}
            className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground"
            style={{
              backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`,
              boxShadow: `inset 3px 0 0 ${color}`,
            }}
          >
            {Math.round(score.total)}/100
            <span aria-hidden className="text-[0.7rem]">›</span>
            <span className="sr-only">, {decisionSummary(score)}</span>
          </button>
        </div>
      }
      back={
        <div className="flex items-center gap-3 pl-3" style={{ boxShadow: `inset 3px 0 0 ${color}` }}>
          <div className="min-w-0 flex-1">
            <ScoreBreakdown score={score} dense />
          </div>
          <button
            type="button"
            aria-label="Hide score parts"
            aria-expanded={open}
            onClick={() => setOpen(false)}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <span aria-hidden>‹</span>
          </button>
        </div>
      }
    />
  );
}

export function SessionList({ sessions }: { sessions: DashboardSessionSummary[] }) {
  return (
    <div data-testid="session-list" className="divide-y">
      {sessions.map((session) => (
        <SessionRow key={session.sessionId} session={session} />
      ))}
    </div>
  );
}
