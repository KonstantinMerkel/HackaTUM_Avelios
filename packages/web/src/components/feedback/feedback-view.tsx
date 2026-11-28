import { sessionScoreOf, type Feedback, type SessionScore, type SessionView, type Utterance } from "@app/shared";
import { cn } from "cn";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import { formatClock } from "@/components/session/time";
import { DECISION_COLOR, DECISION_LABEL, decisionSummary } from "../outcome";
import { ScoreBreakdown } from "../score-breakdown";
import { SlideReveal } from "../slide-reveal";
import { DiagnosisCard } from "./diagnosis-card";
import { ExpandableSection } from "../expandable-section";
import { FulfillmentChart } from "./fulfillment-chart";
import { InvestigationsFeedbackView, investigationsMeta } from "./investigations-section";
import { MetricScores } from "./metric-scores";
import { PatientRevealCard, PatientRevealDetails } from "./patient-reveal";
import { TranscriptView } from "./transcript-view";

export interface FeedbackViewProps {
  feedback: Feedback;
  session: SessionView;
  utterances: Utterance[];
  highlightUtteranceId?: string;
  className?: string;
  /**
   * Opens a transcript moment in place instead of deep-linking to the owner's
   * feedback route. The shared page sets this, because a viewer holds a token
   * rather than a session id and must not be navigated out of the shared view.
   */
  selectMomentInPlace?: boolean;
}

type SectionKey = "moments" | "checklist" | "investigations" | "transcript";

/**
 * The feedback page in two layers. The first screen answers "how did it go":
 * score, coverage, duration, skill scores, the diagnosis and next-steps
 * verdicts and the patient reveal teaser. The revealed case opens full width
 * below them, and everything longer sits in expandable sections. A deep link to a transcript moment (?u=) opens the
 * transcript in the same render, so the highlighted turn can scroll into view.
 */
export function FeedbackView({
  feedback,
  session,
  utterances,
  highlightUtteranceId,
  className,
  selectMomentInPlace,
}: FeedbackViewProps) {
  const utterancesById = useMemo(
    () => new Map(utterances.map((utterance) => [utterance.id, utterance])),
    [utterances],
  );
  const positiveMarkers = feedback.markers.filter((marker) => marker.kind === "positive");
  const negativeMarkers = feedback.markers.filter((marker) => marker.kind === "negative");
  const covered = feedback.checklist.filter((item) => item.covered).length;
  const score = sessionScoreOf(feedback);

  const [open, setOpen] = useState<Record<SectionKey, boolean>>(() => ({
    moments: false,
    checklist: false,
    investigations: false,
    transcript: Boolean(highlightUtteranceId),
  }));
  const [linkedUtterance, setLinkedUtterance] = useState(highlightUtteranceId);
  const [revealOpen, setRevealOpen] = useState(false);

  // A new deep link opens the transcript during render, not in an effect, so
  // the transcript's own scroll effect already sees it open.
  if (highlightUtteranceId !== linkedUtterance) {
    setLinkedUtterance(highlightUtteranceId);

    if (highlightUtteranceId && !open.transcript) {
      setOpen((current) => ({ ...current, transcript: true }));
    }
  }

  const section = (key: SectionKey) => ({
    open: open[key],
    onOpenChange: (next: boolean) => setOpen((current) => ({ ...current, [key]: next })),
  });
  const forgottenCount = feedback.forgotten.length;
  const onSelectMoment = selectMomentInPlace
    ? (utteranceId: string) => {
        setLinkedUtterance(utteranceId);
        setOpen((current) => ({ ...current, transcript: true }));
      }
    : undefined;

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SessionScoreTile score={score} />
        <SummaryStat
          label="Checklist findings covered"
          value={`${covered}/${feedback.checklist.length}`}
        />
        <SummaryStat
          label={
            feedback.investigations && feedback.investigations.penaltyMinutes > 0
              ? `Duration, including ${feedback.investigations.penaltyMinutes} min for tests`
              : "Duration spent in the conversation"
          }
          value={formatClock(feedback.durationMs)}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <MetricScores metrics={feedback.metrics} />
          <PatientRevealCard session={session} open={revealOpen} onOpenChange={setRevealOpen} />
        </div>
        <DecisionPanel feedback={feedback} />
      </div>

      {revealOpen ? <PatientRevealDetails sessionId={session.id} /> : null}

      <ExpandableSection
        title="Moments"
        meta={`${positiveMarkers.length} strengths, ${negativeMarkers.length} to improve`}
        testId="feedback-moments"
        {...section("moments")}
      >
        <div className="grid gap-6 md:grid-cols-2">
          <FeedbackMoments
            title="What went well"
            items={feedback.wentWell}
            markers={positiveMarkers}
            utterancesById={utterancesById}
            sessionId={feedback.sessionId}
            onSelectMoment={onSelectMoment}
            emptyText="No standout moments were recorded for this conversation."
          />
          <FeedbackMoments
            title="What was lacking"
            items={feedback.lacking}
            markers={negativeMarkers}
            utterancesById={utterancesById}
            sessionId={feedback.sessionId}
            onSelectMoment={onSelectMoment}
            emptyText="Nothing major was flagged as lacking."
          />
        </div>
      </ExpandableSection>

      <ExpandableSection
        title="Checklist"
        meta={
          forgottenCount === 0
            ? "Nothing forgotten"
            : `${forgottenCount} forgotten ${forgottenCount === 1 ? "question" : "questions"}`
        }
        testId="feedback-checklist"
        {...section("checklist")}
      >
        <div className="flex flex-col gap-6">
          <div data-testid="forgotten-items" className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Forgotten questions</h3>
            {forgottenCount === 0 ? (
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
          </div>
          <FulfillmentChart feedback={feedback} bare />
        </div>
      </ExpandableSection>

      <ExpandableSection
        title="Tests"
        meta={investigationsMeta(feedback.investigations)}
        testId="feedback-investigations"
        {...section("investigations")}
      >
        <InvestigationsFeedbackView value={feedback.investigations} />
      </ExpandableSection>

      <ExpandableSection
        title="Transcript"
        meta={`${utterances.length} turns`}
        testId="feedback-transcript"
        {...section("transcript")}
      >
        <TranscriptView
          utterances={utterances}
          markers={feedback.markers}
          patientName={session.patientName}
          highlightUtteranceId={highlightUtteranceId}
          bare
        />
      </ExpandableSection>
    </div>
  );
}

/** Diagnosis and next steps: the decision part of the score, in one panel. */
function DecisionPanel({ feedback }: { feedback: Feedback }) {
  return (
    <section
      aria-labelledby="decision-title"
      className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
    >
      <h2 id="decision-title" className="font-medium">
        Clinical decision
      </h2>
      {feedback.diagnosis ? (
        <DiagnosisCard comparison={feedback.diagnosis} />
      ) : (
        <div data-testid="diagnosis-missing" className="flex flex-col gap-1 text-sm">
          <p className="text-xs text-muted-foreground">Diagnosis</p>
          <p className="text-muted-foreground">
            No suspected diagnosis was entered, so it counts as incorrect in the session score.
            Reveal the patient to see it.
          </p>
        </div>
      )}
      <NextStepsBlock assessment={feedback.nextSteps ?? null} />
    </section>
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
          <div className="flex items-start justify-between gap-2 px-4 py-3 pl-5">
            <div className="min-w-0">
              <span className={TILE_LABEL}>Session score</span>
              <span className="mt-1 block font-heading text-2xl font-medium tracking-tight">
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
          <div className="flex items-start gap-2 px-4 py-3 pl-5">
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
function NextStepsBlock({ assessment }: { assessment: NonNullable<Feedback["nextSteps"]> | null }) {
  return (
    <div data-testid="next-steps-assessment" className="flex flex-col gap-2 border-t pt-4 text-sm">
      <p className="text-xs text-muted-foreground">Next steps</p>
      {assessment ? (
        <>
          <p className="font-medium">{assessment.entered}</p>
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
          <p className="line-clamp-2 text-muted-foreground" title={assessment.explanation}>
            {assessment.explanation}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          No next steps were entered, so this part scores 0 of 15 points. Next time, add the
          investigations or management you would start, for example an ECG or a chest X-ray.
        </p>
      )}
    </div>
  );
}

interface SummaryStatProps {
  label: string;
  value: string;
}

function SummaryStat({ label, value }: SummaryStatProps) {
  return (
    <div className="summary-stat rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-2xl font-semibold tracking-tight">{value}</p>
    </div>
  );
}

interface FeedbackMomentsProps {
  title: string;
  items: string[];
  markers: Feedback["markers"];
  utterancesById: Map<string, Utterance>;
  sessionId: string;
  emptyText: string;
  /** When set, a moment opens the transcript here instead of deep-linking. */
  onSelectMoment?: (utteranceId: string) => void;
}

function FeedbackMoments({
  title,
  items,
  markers,
  utterancesById,
  sessionId,
  emptyText,
  onSelectMoment,
}: FeedbackMomentsProps) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{title}</h3>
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

            const key = `${marker.utteranceId}-${marker.metric}-${index}`;
            const className =
              "block w-full rounded-lg border bg-muted/30 p-2.5 text-left transition-colors hover:bg-muted";
            const body = (
              <>
                <p className="line-clamp-2 text-sm italic">"{utterance.text}"</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[0.65rem]">
                    {marker.kind === "positive" ? "Strength" : "Improve"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">{marker.note}</span>
                  {marker.uncertain ? <UncertainBadge /> : null}
                </div>
              </>
            );

            if (onSelectMoment) {
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectMoment(marker.utteranceId)}
                  className={className}
                >
                  {body}
                </button>
              );
            }

            return (
              <Link
                key={key}
                to="/session/$sessionId/feedback"
                params={{ sessionId }}
                search={{ u: marker.utteranceId }}
                resetScroll={false}
                className={className}
              >
                {body}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
