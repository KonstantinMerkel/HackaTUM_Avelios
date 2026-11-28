import { sessionScoreParts, type SessionScore, type SessionScorePart } from "@app/shared";
import { OUTCOME_LABEL, nextStepsShortLabel } from "./outcome";

const SHORT_LABEL: Record<SessionScorePart["key"], string> = {
  skills: "Communication",
  coverage: "Checklist",
  decision: "Decision",
};

/** Whole points read best ("2/30"); the bars keep the exact share. */
function formatPoints(value: number): string {
  return String(Math.round(value));
}

function detail(part: SessionScorePart, score: SessionScore): string {
  switch (part.key) {
    case "skills":
      return `Communication, average ${Math.round(part.value)}/100`;
    case "coverage":
      return `${Math.round(part.value)}% of checklist findings covered`;
    case "decision":
      return (part.halves ?? [])
        .map(
          (half) =>
            `${half.label} ${formatPoints(half.points)}/${formatPoints(half.max)} (${
              half.key === "diagnosis" ? OUTCOME_LABEL[score.outcome] : nextStepsShortLabel(score.nextSteps)
            })`,
        )
        .join(", ");
  }
}

function Bar({ points, max }: { points: number; max: number }) {
  return (
    <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" role="presentation">
      <div
        className="h-full rounded-full bg-foreground/70"
        style={{ width: `${max === 0 ? 0 : (points / max) * 100}%` }}
      />
    </div>
  );
}

/**
 * Where the session score comes from, as points per part out of its maximum,
 * laid out side by side so it fits in the space of the score it replaces. The
 * decision part shows its two halves (diagnosis, next steps) as a split bar.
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
          {part.halves ? (
            <>
              <div className="mt-1 flex gap-0.5">
                {part.halves.map((half) => (
                  <Bar key={half.key} points={half.points} max={half.max} />
                ))}
              </div>
              {/* List rows are wide: one line keeps them short. The narrow score
                  tile stacks the halves so the column fits next to the others. */}
              <p aria-hidden className="mt-0.5 text-[0.625rem] leading-tight text-muted-foreground tabular-nums">
                <span className={dense ? "whitespace-nowrap" : "block whitespace-nowrap"}>
                  Dx {formatPoints(part.halves[0]?.points ?? 0)}
                </span>
                {dense ? " · " : null}
                <span className={dense ? "whitespace-nowrap" : "block whitespace-nowrap"}>
                  Steps {formatPoints(part.halves[1]?.points ?? 0)}
                </span>
              </p>
            </>
          ) : (
            <div className="mt-1 flex">
              <Bar points={part.points} max={part.max} />
            </div>
          )}
        </div>
      ))}
    </dl>
  );
}
