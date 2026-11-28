import type { PatternKind, StudentProfile } from "@app/shared";
import { countRemainingPairs, selectPair } from "./selection.js";
import { getStudentProfile, updateProfileAfterFeedback } from "./state.js";
import { syncEmbeddings } from "../embedding/index.js";
import { getCaseMap } from "./case-map.js";
import type { SelectedPair, SelectionTrace } from "./types.js";

export { getCaseMap, getStudentProfile, selectPair, updateProfileAfterFeedback };
export type { SelectedPair, SelectionTrace };

/**
 * Picks the next pair after making sure every record and persona has a current
 * embedding. Embedding failures never block a session: the scalar draw runs
 * on whatever vectors exist. `allowedRecordIds` narrows the candidate records,
 * which is how a patient set scopes the draw; the caller resolves the set,
 * because the scheduler knows nothing about patient sets.
 */
export async function selectNextPair(
  profile: StudentProfile = getStudentProfile(),
  allowedRecordIds?: ReadonlySet<string>,
): Promise<SelectedPair> {
  try {
    await syncEmbeddings();
  } catch (error) {
    console.error("[scheduler] embedding sync failed", error);
  }

  return selectPair(profile, Math.random, allowedRecordIds);
}

export interface SchedulerPatternSummary {
  key: string;
  kind: PatternKind;
  name: string;
  strength: number;
  ease: number;
  interval: number;
  dueAt: number;
  lastScore: number | null;
  reviewCount: number;
  due: boolean;
}

export interface SchedulerSummary {
  sessionCount: number;
  processedSessions: number;
  remainingPairs: number;
  duePatterns: SchedulerPatternSummary[];
  weakestPatterns: SchedulerPatternSummary[];
}

function parseName(key: string): string {
  const separator = key.indexOf(":");
  return separator === -1 ? key : key.slice(separator + 1);
}

/**
 * Read-only debug view of the scheduler state, intended for the dashboard
 * later. It does not change the dashboard and does not consume a selection.
 */
export function getSchedulerSummary(profile: StudentProfile = getStudentProfile()): SchedulerSummary {
  const { sessionCount, processedSessionIds, patterns } = profile.schedulerState;

  const summaries: SchedulerPatternSummary[] = Object.entries(patterns).map(([key, item]) => ({
    key,
    kind: item.kind,
    name: parseName(key),
    strength: item.strength,
    ease: item.ease,
    interval: item.interval,
    dueAt: item.dueAt,
    lastScore: item.lastScore,
    reviewCount: item.reviewCount,
    due: item.dueAt <= sessionCount,
  }));

  const duePatterns = summaries
    .filter((item) => item.due)
    .sort((left, right) => left.strength - right.strength || left.dueAt - right.dueAt)
    .slice(0, 10);
  const weakestPatterns = [...summaries]
    .sort((left, right) => left.strength - right.strength || left.reviewCount - right.reviewCount)
    .slice(0, 10);

  return {
    sessionCount,
    processedSessions: processedSessionIds.length,
    remainingPairs: countRemainingPairs(),
    duePatterns,
    weakestPatterns,
  };
}
