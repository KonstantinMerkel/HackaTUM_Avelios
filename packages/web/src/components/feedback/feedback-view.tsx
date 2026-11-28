import type { Feedback, SessionView, Utterance } from "@app/shared";
import { cn } from "cn";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatClock } from "@/components/session/time";
import { DiagnosisCard } from "./diagnosis-card";
import { FulfillmentChart } from "./fulfillment-chart";
import { MetricScores } from "./metric-scores";
import { TranscriptView } from "./transcript-view";

export interface FeedbackViewProps {
  feedback: Feedback;
  session: SessionView;
  utterances: Utterance[];
  highlightUtteranceId?: string;
  className?: string;
}

export function FeedbackView({
  feedback,
  session,
  utterances,
  highlightUtteranceId,
  className,
}: FeedbackViewProps) {
  const utterancesById = useMemo(
    () => new Map(utterances.map((utterance) => [utterance.id, utterance])),
    [utterances],
  );
  const positiveMarkers = feedback.markers.filter((marker) => marker.kind === "positive");
  const negativeMarkers = feedback.markers.filter((marker) => marker.kind === "negative");
  const covered = feedback.checklist.filter((item) => item.covered).length;
  const finalPercent = feedback.fulfillment[feedback.fulfillment.length - 1]?.percent ?? 0;

  return (
    <div className={cn("flex flex-col gap-8", className)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryStat
          label="Duration"
          value={formatClock(feedback.durationMs)}
          hint={`expected ${formatClock(feedback.expectedDurationMs)}`}
        />
        <SummaryStat
          label="Checklist"
          value={`${covered}/${feedback.checklist.length}`}
          hint={`${Math.round(finalPercent)}% of findings covered`}
        />
        <SummaryStat
          label="Session"
          value="Completed"
          hint={session.mode === "text" ? "Text mode" : "Voice mode"}
        />
      </div>

      {feedback.evaluator ? (
        <p data-testid="evaluator-note" className="text-xs text-muted-foreground">
          {feedback.evaluator === "jev"
            ? "Scored with Jev decision model"
            : "Scored with LLM evaluator"}
        </p>
      ) : null}

      <MetricScores metrics={feedback.metrics} />

      <div className="grid gap-4 md:grid-cols-2">
        <FeedbackMomentsCard
          title="What went well"
          items={feedback.wentWell}
          markers={positiveMarkers}
          utterancesById={utterancesById}
          sessionId={feedback.sessionId}
          emptyText="No standout moments were recorded for this conversation."
        />
        <FeedbackMomentsCard
          title="What was lacking"
          items={feedback.lacking}
          markers={negativeMarkers}
          utterancesById={utterancesById}
          sessionId={feedback.sessionId}
          emptyText="Nothing major was flagged as lacking."
        />
      </div>

      <Card data-testid="forgotten-items">
        <CardHeader>
          <CardTitle>Forgotten questions</CardTitle>
        </CardHeader>
        <CardContent>
          {feedback.forgotten.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every checklist item was covered. Nothing was forgotten.
            </p>
          ) : (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {feedback.forgotten.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {feedback.diagnosis ? <DiagnosisCard comparison={feedback.diagnosis} /> : null}

      <FulfillmentChart feedback={feedback} />

      <TranscriptView
        utterances={utterances}
        markers={feedback.markers}
        patientName={session.patientName}
        highlightUtteranceId={highlightUtteranceId}
      />
    </div>
  );
}

interface SummaryStatProps {
  label: string;
  value: string;
  hint: string;
}

function SummaryStat({ label, value, hint }: SummaryStatProps) {
  return (
    <div className="summary-stat rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-heading text-xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

interface FeedbackMomentsCardProps {
  title: string;
  items: string[];
  markers: Feedback["markers"];
  utterancesById: Map<string, Utterance>;
  sessionId: string;
  emptyText: string;
}

function FeedbackMomentsCard({
  title,
  items,
  markers,
  utterancesById,
  sessionId,
  emptyText,
}: FeedbackMomentsCardProps) {
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}

        {markers.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Transcript moments
            </p>
            {markers.map((marker, index) => {
              const utterance = utterancesById.get(marker.utteranceId);

              if (!utterance) {
                return null;
              }

              return (
                <Link
                  key={`${marker.utteranceId}-${marker.metric}-${index}`}
                  to="/session/$sessionId/feedback"
                  params={{ sessionId }}
                  search={{ u: marker.utteranceId }}
                  resetScroll={false}
                  className="block rounded-lg border bg-muted/30 p-2.5 transition-colors hover:bg-muted"
                >
                  <p className="line-clamp-2 text-sm italic">"{utterance.text}"</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[0.65rem]">
                      {marker.kind === "positive" ? "Strength" : "Improve"}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{marker.note}</span>
                    {marker.uncertain ? <UncertainBadge /> : null}
                  </div>
                </Link>
              );
            })}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
