import { systemsForTopics, type PatientSetFilter } from "@app/shared";

/** The record fields a filter can look at. Deliberately no diagnosis. */
export interface MatchableRecord {
  topics: string[];
  complexity: string;
  checklist: { category: string }[];
}

function normalise(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * True when the record satisfies the filter. An empty facet imposes no
 * constraint, so the empty filter matches the whole library; a non-empty facet
 * matches when any of its values applies, and every non-empty facet must match.
 */
export function matchesFilter(record: MatchableRecord, filter: PatientSetFilter): boolean {
  if (filter.systems.length > 0) {
    const wanted = new Set<string>(filter.systems);

    if (!systemsForTopics(record.topics).some((system) => wanted.has(system))) {
      return false;
    }
  }

  if (filter.topics.length > 0) {
    const wanted = new Set(filter.topics.map(normalise));

    if (!record.topics.some((topic) => wanted.has(normalise(topic)))) {
      return false;
    }
  }

  if (filter.complexity.length > 0) {
    const wanted = new Set<string>(filter.complexity);

    if (!wanted.has(record.complexity)) {
      return false;
    }
  }

  if (filter.checklistCategories.length > 0) {
    const wanted = new Set(filter.checklistCategories.map(normalise));

    if (!record.checklist.some((item) => wanted.has(normalise(item.category)))) {
      return false;
    }
  }

  return true;
}
