import type { DiagnosisComparison } from "@app/shared";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";

const MATCH_LABEL: Record<DiagnosisComparison["match"], string> = {
  correct: "Correct",
  partial: "Partially correct",
  incorrect: "Incorrect",
};

const MATCH_CLASS: Record<DiagnosisComparison["match"], string> = {
  correct: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  partial: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  incorrect: "bg-destructive/10 text-destructive",
};

export interface DiagnosisCardProps {
  comparison: DiagnosisComparison;
  className?: string;
}

/** The suspected against the actual diagnosis, compact, for the decision panel. */
export function DiagnosisCard({ comparison, className }: DiagnosisCardProps) {
  return (
    <div className={cn("flex flex-col gap-2 text-sm", className)} data-testid="diagnosis-comparison">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Diagnosis</p>
        <Badge variant="secondary" className={MATCH_CLASS[comparison.match]}>
          {MATCH_LABEL[comparison.match]}
        </Badge>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-xs text-muted-foreground">Your suspected diagnosis</p>
          <p className="font-medium">{comparison.suspected}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Actual diagnosis</p>
          <p className="font-medium">{comparison.actual}</p>
        </div>
      </div>
      <p className="line-clamp-2 text-muted-foreground" title={comparison.explanation}>
        {comparison.explanation}
      </p>
    </div>
  );
}
