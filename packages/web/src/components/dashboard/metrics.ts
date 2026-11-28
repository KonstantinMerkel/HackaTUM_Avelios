import type { MetricKey, MetricScore } from "@app/shared";

export const METRIC_LABELS: Record<MetricKey, string> = {
  conversationBalance: "Conversation balance",
  empathy: "Empathy",
  goalDirectedness: "Goal-directedness",
  layComprehensibility: "Lay comprehensibility",
  timeEffectiveness: "Time effectiveness",
};

const sessionDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const shortSessionDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatSessionDate(ms: number): string {
  return sessionDate.format(new Date(ms));
}

/** Session labels need the time because a student can train twice on one day. */
export function formatTrendSessionDate(ms: number): string {
  return shortSessionDate.format(new Date(ms));
}

export function formatScore(score: MetricScore): string {
  return score === null ? "n/a" : `${Math.round(score)}`;
}

export function capitalize(text: string): string {
  return text.length === 0 ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function missedCategorySentence(category: string, coverageRate: number): string {
  return `${capitalize(category)} asked about in only ${Math.round(coverageRate)}% of sessions`;
}
