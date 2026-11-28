import { cn } from "cn";
import { TimerIcon } from "lucide-react";
import { formatClock } from "./time";

export interface SessionTimerProps {
  elapsedMs: number;
  hardLimitMs: number;
  ended?: boolean;
  className?: string;
}

const WARNING_REMAINING_MS = 2 * 60_000;

function timerTone(elapsedMs: number, hardLimitMs: number): string {
  if (elapsedMs >= hardLimitMs) {
    return "text-destructive";
  }

  if (hardLimitMs - elapsedMs <= WARNING_REMAINING_MS) {
    return "text-amber-600 dark:text-amber-500";
  }

  return "text-foreground";
}

export function SessionTimer({
  elapsedMs,
  hardLimitMs,
  ended = false,
  className,
}: SessionTimerProps) {
  const remainingMs = Math.max(0, hardLimitMs - elapsedMs);

  return (
    <div
      data-testid="timer"
      role="timer"
      aria-label={`Elapsed ${formatClock(elapsedMs)}, ${formatClock(remainingMs)} remaining`}
      className={cn("flex items-center gap-2", className)}
    >
      <TimerIcon className="size-4 text-muted-foreground" aria-hidden />
      <span
        className={cn(
          "font-mono text-xl leading-none font-medium tabular-nums",
          timerTone(elapsedMs, hardLimitMs),
        )}
      >
        {formatClock(elapsedMs)}
      </span>
      <span className="text-xs text-muted-foreground">
        {ended
          ? "session ended"
          : `limit ${formatClock(hardLimitMs)} / ${formatClock(remainingMs)} left`}
      </span>
    </div>
  );
}
