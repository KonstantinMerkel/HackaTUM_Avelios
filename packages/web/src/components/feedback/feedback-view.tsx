import { sessionScoreOf, type Feedback, type SessionScore, type SessionView, type Utterance } from "@app/shared";
import { cn } from "cn";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatClock } from "@/components/session/time";
import { DECISION_COLOR, DECISION_LABEL, decisionSummary } from "../outcome";
import { ScoreBreakdown } from "../score-breakdown";
import { SlideReveal } from "../slide-reveal";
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
  const score = sessionScoreOf(feedback);

  return (
    <div className={cn("flex flex-col gap-8", className)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryStat
          label="Duration spent in the conversation"
          value={formatClock(feedback.durationMs)}
        />
        <SummaryStat
          label="Checklist findings covered"
          value={`${covered}/${feedback.checklist.length}`}
        />
        <SessionScoreTile score={score} />
      </div>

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

      {feedback.diagnosis ? (
        <DiagnosisCard comparison={feedback.diagnosis} />
      ) : (
        <Card data-testid="diagnosis-missing">
          <CardHeader>
            <CardTitle>Diagnosis</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              No suspected diagnosis was entered, so it counts as incorrect in the session score.
              The case diagnosis stays hidden because the case can come back with another patient.
            </p>
          </CardContent>
        </Card>
      )}

      <NextStepsCard assessment={feedback.nextSteps ?? null} />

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

const TILE_LABEL = "mb-2 block text-[0.6875rem] tracking-[0.04em] text-muted-foreground uppercase";

/** The session score; its parts slide in over it, in the same tile. */
function SessionScoreTile({ score }: { score: SessionScore }) {
  const [open, setOpen] = useState(false);
  const toggle = (label: string, glyph: string) => (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="-mt-1 -mr-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <span aria-hidden>{glyph}</span>
    </button>
  );

  return (
    <div
      data-testid="session-score"
      data-open={open}
      data-decision={score.decisionLevel}
      className="rounded-xl bg-card ring-1 ring-foreground/10"
      style={{
        borderRadius: "var(--radius-panel)",
        boxShadow: `inset 4px 0 0 ${DECISION_COLOR[score.decisionLevel]}, var(--shadow-panel)`,
      }}
    >
      <SlideReveal
        open={open}
        onOpenChange={setOpen}
        className="rounded-[inherit]"
        front={
          <div className="flex items-start justify-between gap-2 p-4 pl-5">
            <div className="min-w-0">
              <span className={TILE_LABEL}>Session score</span>
              <span className="mt-1 block font-heading text-3xl font-medium tracking-tight">
                {Math.round(score.total)}/100
              </span>
              <span className="mt-1 block truncate text-xs text-muted-foreground" title={decisionSummary(score)}>
                {decisionSummary(score)}
                <span className="sr-only"> ({DECISION_LABEL[score.decisionLevel]})</span>
              </span>
            </div>
            {toggle("Show score parts", "›")}
          </div>
        }
        back={
          <div className="flex items-start gap-2 p-4 pl-5">
            <div className="min-w-0 flex-1">
              <span className={TILE_LABEL}>{Math.round(score.total)}/100 from</span>
              <ScoreBreakdown score={score} />
            </div>
            {toggle("Hide score parts", "‹")}
          </div>
        }
      />
    </div>
  );
}

const CORRECTNESS_TEXT = {
  correct: "Appropriate, nothing unneeded",
  partial: "Partly appropriate, some steps unneeded",
  incorrect: "Not appropriate, or too many unneeded steps",
} as const;

const COMPLETENESS_TEXT = {
  complete: "Key steps covered",
  partial: "Some key steps missing",
  incomplete: "Most key steps missing",
} as const;

/** The student's next steps and the two judgements: correct and complete. */
function NextStepsCard({ assessment }: { assessment: NonNullable<Feedback["nextSteps"]> | null }) {
  return (
    <Card data-testid="next-steps-assessment">
      <CardHeader>
        <CardTitle>Next steps</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {assessment ? (
          <>
            <p>
              <span className="text-muted-foreground">You proposed: </span>
              <span className="font-medium">{assessment.entered}</span>
            </p>
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Correct</dt>
                <dd>{CORRECTNESS_TEXT[assessment.correctness]}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Complete</dt>
                <dd>{COMPLETENESS_TEXT[assessment.completeness]}</dd>
              </div>
            </dl>
            <p className="text-muted-foreground">{assessment.explanation}</p>
          </>
        ) : (
          <p className="text-muted-foreground">
            No next steps were entered, so this part scores 0 of 15 points. Next time, add the
            investigations or management you would start, for example an ECG or a chest X-ray.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

interface SummaryStatProps {
  label: string;
  value: string;
}

function SummaryStat({ label, value }: SummaryStatProps) {
  return (
    <div className="summary-stat rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-3xl font-semibold tracking-tight">{value}</p>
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
