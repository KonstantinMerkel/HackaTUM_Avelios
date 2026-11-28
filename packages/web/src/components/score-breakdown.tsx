import { sessionScoreParts, type SessionScore, type SessionScorePart } from "@app/shared";
import { OUTCOME_LABEL } from "./outcome";

const SHORT_LABEL: Record<SessionScorePart["key"], string> = {
  skills: "Communication",
  coverage: "Checklist",
  diagnosis: "Diagnosis",
};

function detail(part: SessionScorePart, score: SessionScore): string {
  switch (part.key) {
    case "skills":
      return `Communication, average ${Math.round(part.value)}/100`;
    case "coverage":
      return `${Math.round(part.value)}% of checklist findings covered`;
    case "diagnosis":
      return OUTCOME_LABEL[score.outcome];
  }
}

/** Whole points read best ("2/30"); the bar keeps the exact share. */
function formatPoints(value: number): string {
  return String(Math.round(value));
}

/**
 * Where the session score comes from, as points per part out of its maximum,
 * laid out side by side so it fits in the space of the score it replaces.
 */
export function ScoreBreakdown({ score, dense = false }: { score: SessionScore; dense?: boolean }) {
  const parts = sessionScoreParts(score);

  return (
    <dl
      data-testid="score-breakdown"
      // Columns size to their labels and spread out, so no label is cut off.
      className="grid justify-between gap-x-3"
      style={{ gridTemplateColumns: `repeat(${parts.length}, minmax(3.5rem, auto))` }}
    >
      {parts.map((part) => (
        <div key={part.key} data-part={part.key} title={detail(part, score)} className="min-w-0">
          <dt className="text-[0.6875rem] whitespace-nowrap text-muted-foreground">{SHORT_LABEL[part.key]}</dt>
          <dd className={`font-semibold tabular-nums ${dense ? "text-xs" : "text-base"}`}>
            {formatPoints(part.points)}
            <span className="font-normal text-muted-foreground">/{formatPoints(part.max)}</span>
            <span className="sr-only">, {detail(part, score)}</span>
          </dd>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" role="presentation">
            <div
              className="h-full rounded-full bg-foreground/70"
              style={{ width: `${part.max === 0 ? 0 : (part.points / part.max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </dl>
  );
}
