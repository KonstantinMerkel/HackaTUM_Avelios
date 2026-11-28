import type { DiagnosisComparison } from "@app/shared";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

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

export function DiagnosisCard({ comparison, className }: DiagnosisCardProps) {
  return (
    <Card className={cn(className)} data-testid="diagnosis-comparison">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Diagnosis</CardTitle>
          <Badge variant="secondary" className={MATCH_CLASS[comparison.match]}>
            {MATCH_LABEL[comparison.match]}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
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
        <p className="text-muted-foreground">{comparison.explanation}</p>
      </CardContent>
    </Card>
  );
}
