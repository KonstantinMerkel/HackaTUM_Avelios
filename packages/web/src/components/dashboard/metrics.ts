import type { MetricKey, MetricScore } from "@app/shared";

export const METRIC_LABELS: Record<MetricKey, string> = {
  conversationBalance: "Conversation balance",
  empathy: "Empathy",
  goalDirectedness: "Goal-directedness",
  layComprehensibility: "Lay comprehensibility",
  timeManagement: "Time management",
};

const sessionDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const shortSessionDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

export function formatSessionDate(ms: number): string {
  return sessionDate.format(new Date(ms));
}

export function formatShortSessionDate(ms: number): string {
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
