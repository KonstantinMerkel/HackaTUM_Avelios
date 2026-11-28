import { cn } from "cn";
import { TimerIcon } from "lucide-react";
import { formatClock } from "./time";

export interface SessionTimerProps {
  elapsedMs: number;
  hardLimitMs: number;
  ended?: boolean;
  /** Part of `elapsedMs` that comes from ordered tests. */
  penaltyMs?: number;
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
  penaltyMs = 0,
  className,
}: SessionTimerProps) {
  const remainingMs = Math.max(0, hardLimitMs - elapsedMs);

  return (
    <div
      data-testid="timer"
      role="timer"
      aria-label={`Elapsed ${formatClock(elapsedMs)}${penaltyMs > 0 ? `, including ${Math.round(penaltyMs / 60_000)} min for tests` : ""}, ${formatClock(remainingMs)} remaining`}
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
      {penaltyMs > 0 ? (
        <span
          data-testid="timer-penalty"
          className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums"
          title="Time added by ordered tests"
        >
          +{Math.round(penaltyMs / 60_000)} min tests
        </span>
      ) : null}
      <span className="text-xs text-muted-foreground">
        {ended
          ? "session ended"
          : `limit ${formatClock(hardLimitMs)} / ${formatClock(remainingMs)} left`}
      </span>
    </div>
  );
}
