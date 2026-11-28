import type { TranscriptMarker, Utterance } from "@app/shared";
import { cn } from "cn";
import { useEffect, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { UncertainBadge } from "@/components/uncertain-badge";
import { METRIC_LABELS } from "./metric-scores";
import { formatClock } from "@/components/session/time";

export interface TranscriptViewProps {
  utterances: Utterance[];
  markers: TranscriptMarker[];
  patientName: string;
  highlightUtteranceId?: string;
  /** Leaves out the heading, for use inside a titled section. */
  bare?: boolean;
  className?: string;
}

export function TranscriptView({
  utterances,
  markers,
  patientName,
  highlightUtteranceId,
  bare = false,
  className,
}: TranscriptViewProps) {
  const markersByUtterance = useMemo(() => {
    const map = new Map<string, TranscriptMarker[]>();

    for (const marker of markers) {
      const existing = map.get(marker.utteranceId);

      if (existing) {
        existing.push(marker);
      } else {
        map.set(marker.utteranceId, [marker]);
      }
    }

    return map;
  }, [markers]);

  useEffect(() => {
    if (!highlightUtteranceId) {
      return;
    }

    // Wait for the transcript to be in the DOM before scrolling. The dashboard
    // deep-links here with ?u=<utteranceId>.
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`utterance-${highlightUtteranceId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [highlightUtteranceId, utterances.length]);

  return (
    <section
      data-testid="transcript"
      aria-labelledby="transcript-title"
      className={cn("flex flex-col gap-3", className)}
    >
      <div className={bare ? "sr-only" : undefined}>
        <h2 id="transcript-title" className="font-heading text-lg font-medium">
          Transcript
        </h2>
        <p className="text-sm text-muted-foreground">
          Highlighted turns are the moments behind the feedback.
        </p>
      </div>

      {utterances.length === 0 ? (
        <p className="text-sm text-muted-foreground">This conversation has no transcript.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {utterances.map((utterance) => {
            const utteranceMarkers = markersByUtterance.get(utterance.id) ?? [];
            const hasPositive = utteranceMarkers.some((marker) => marker.kind === "positive");
            const hasNegative = utteranceMarkers.some((marker) => marker.kind === "negative");
            const highlighted = highlightUtteranceId === utterance.id;

            return (
              <article
                key={utterance.id}
                id={`utterance-${utterance.id}`}
                data-utterance-id={utterance.id}
                className={cn(
                  "scroll-mt-24 rounded-xl border bg-card p-3 transition-colors",
                  hasPositive && "border-emerald-500/40 bg-emerald-500/[0.04]",
                  hasNegative && "border-destructive/40 bg-destructive/[0.04]",
                  highlighted && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                )}
              >
                <header className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant={utterance.speaker === "student" ? "secondary" : "outline"}>
                    {utterance.speaker === "student" ? "You" : patientName}
                  </Badge>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {formatClock(utterance.startMs)}
                  </span>
                  {highlighted ? <Badge>Linked moment</Badge> : null}
                </header>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{utterance.text}</p>
                {utteranceMarkers.length > 0 ? (
                  <ul className="mt-2 flex flex-col gap-1 border-t pt-2">
                    {utteranceMarkers.map((marker, index) => (
                      <li
                        key={`${marker.metric}-${marker.kind}-${index}`}
                        className="flex flex-wrap items-baseline gap-2 text-xs"
                      >
                        <span
                          className={cn(
                            "font-medium",
                            marker.kind === "positive"
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-destructive",
                          )}
                        >
                          {METRIC_LABELS[marker.metric]}
                        </span>
                        <span className="text-muted-foreground">{marker.note}</span>
                        {marker.uncertain ? <UncertainBadge /> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
