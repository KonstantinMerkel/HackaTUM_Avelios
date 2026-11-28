import { cn } from "cn";
import { TimerIcon } from "lucide-react";
import { formatClock } from "./time";

export interface SessionTimerProps {
  elapsedMs: number;
  expectedDurationMs: number;
  hardLimitMs: number;
  ended?: boolean;
  className?: string;
}

function timerTone(elapsedMs: number, expectedDurationMs: number, hardLimitMs: number): string {
  if (elapsedMs >= expectedDurationMs || elapsedMs >= hardLimitMs * 0.9) {
    return "text-destructive";
  }

  if (elapsedMs >= expectedDurationMs * 0.8 || elapsedMs >= hardLimitMs * 0.75) {
    return "text-amber-600 dark:text-amber-500";
  }

  return "text-foreground";
}

export function SessionTimer({
  elapsedMs,
  expectedDurationMs,
  hardLimitMs,
  ended = false,
  className,
}: SessionTimerProps) {
  return (
    <div
      data-testid="timer"
      role="timer"
      aria-label={`Elapsed ${formatClock(elapsedMs)}`}
      className={cn("flex items-center gap-2", className)}
    >
      <TimerIcon className="size-4 text-muted-foreground" aria-hidden />
      <span
        className={cn(
          "font-mono text-xl leading-none font-medium tabular-nums",
          timerTone(elapsedMs, expectedDurationMs, hardLimitMs),
        )}
      >
        {formatClock(elapsedMs)}
      </span>
      <span className="text-xs text-muted-foreground">
        expected {formatClock(expectedDurationMs)}
        {ended ? "" : ` / limit ${formatClock(hardLimitMs)}`}
      </span>
    </div>
  );
}
