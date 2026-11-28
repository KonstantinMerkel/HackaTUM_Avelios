import type { PatternKind, PatternState } from "@app/shared";

export const FALLBACK_PATTERN_URGENCY = 0.35;

/** Strength of an unseen pattern before its first review. */
const INITIAL_STRENGTH = 50;

const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
const MAX_INTERVAL = 30;
const PASS_SCORE = 60;

export function patternKey(kind: PatternKind, name: string): string {
  return `${kind}:${name}`;
}

/**
 * How urgently a pattern should come back. Combines weakness (1 - strength)
 * with how overdue the item is. Unseen patterns keep a moderate exploration
 * weight so new material still appears.
 */
export function patternUrgency(
  patterns: Record<string, PatternState>,
  kind: PatternKind,
  name: string,
  sessionCount: number,
): number {
  const item = patterns[patternKey(kind, name)];

  if (!item) {
    return FALLBACK_PATTERN_URGENCY;
  }

  const weakness = 1 - item.strength / 100;
  const lead = item.dueAt - sessionCount;
  const dueFactor = lead <= 0 ? 1 : Math.max(0.2, 1 - lead / Math.max(1, item.interval + 1));

  return (0.15 + 0.85 * weakness) * dueFactor;
}

/**
 * Folds one score into a pattern. Poor results reset the interval to one
 * session, good results multiply it by the ease factor, and the ease itself
 * follows SM-2 so repeated failures make the item come back sooner.
 */
export function reviewPattern(
  previous: PatternState | undefined,
  kind: PatternKind,
  score: number,
  sessionCount: number,
): PatternState {
  const item: PatternState = previous ?? {
    kind,
    strength: INITIAL_STRENGTH,
    ease: 2.5,
    interval: 0,
    dueAt: 0,
    lastScore: null,
    reviewCount: 0,
  };

  const quality = Math.max(0, Math.min(5, score / 20));
  const ease = Math.max(
    MIN_EASE,
    Math.min(MAX_EASE, item.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))),
  );
  const strength =
    item.reviewCount === 0 ? score : Math.round((0.45 * score + 0.55 * item.strength) * 10) / 10;

  let interval: number;

  if (score < PASS_SCORE) {
    interval = 1;
  } else if (item.reviewCount === 0) {
    interval = 2;
  } else if (item.reviewCount === 1) {
    interval = 3;
  } else {
    interval = Math.min(
      MAX_INTERVAL,
      Math.max(item.interval + 1, Math.round(item.interval * ease)),
    );
  }

  return {
    kind,
    strength,
    ease: Math.round(ease * 100) / 100,
    interval,
    dueAt: sessionCount + interval,
    lastScore: score,
    reviewCount: item.reviewCount + 1,
  };
}

/** Reviews every observed pattern and returns the next patterns map. */
export function reviewPatterns(
  patterns: Record<string, PatternState>,
  reviews: { kind: PatternKind; name: string; score: number }[],
  sessionCount: number,
): Record<string, PatternState> {
  const next: Record<string, PatternState> = { ...patterns };

  for (const review of reviews) {
    const key = patternKey(review.kind, review.name);
    next[key] = reviewPattern(next[key], review.kind, review.score, sessionCount);
  }

  return next;
}
