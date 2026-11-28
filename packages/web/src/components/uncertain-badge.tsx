import { cn } from "cn";
import { Badge } from "@/components/ui/badge";

const UNCERTAIN_EXPLANATION =
  "The evaluator was not confident about this moment, so it was treated conservatively.";

/** Marks a transcript signal that fell below the evaluator's confidence threshold. */
export function UncertainBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      data-testid="marker-uncertain"
      title={UNCERTAIN_EXPLANATION}
      aria-label={UNCERTAIN_EXPLANATION}
      className={cn(
        "border-amber-500/40 text-[0.65rem] text-amber-700 dark:text-amber-400",
        className,
      )}
    >
      uncertain
    </Badge>
  );
}
