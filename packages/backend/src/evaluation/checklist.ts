import type { ChecklistItem, MedicalRecord } from "@app/shared";

export interface ChecklistEntry {
  itemId: string;
  source: "case" | "standard";
  category: string;
  finding: string;
}

interface StandardItemDefinition {
  /** Stable suffix for the item id. */
  slug: string;
  category: string;
  finding: string;
  /** Topic words used to spot a case item that already covers this question. */
  keywords: string[];
  /** True for single-topic categories where any case item covers them. */
  categoryCoversTopic?: boolean;
}

/** Asked about in every history. */
const EVERYONE_ITEMS: StandardItemDefinition[] = [
  {
    slug: "allergies",
    category: "allergies",
    finding: "Allergies",
    keywords: ["allerg"],
    categoryCoversTopic: true,
  },
  {
    slug: "medication",
    category: "medication",
    finding: "Current medication",
    keywords: ["medic", "drug", "tablet", "pill", "prescri"],
    categoryCoversTopic: true,
  },
  {
    slug: "pre-existing-conditions",
    category: "pre-existing conditions",
    finding: "Pre-existing conditions",
    keywords: ["condition", "disease", "illness", "chronic"],
    categoryCoversTopic: true,
  },
  {
    slug: "family-history",
    category: "family history",
    finding: "Family history",
    keywords: ["family", "relative", "parent", "sibling", "hereditar"],
    categoryCoversTopic: true,
  },
  {
    slug: "smoking",
    category: "social history",
    finding: "Smoking",
    keywords: ["smok", "tobacco", "cigarette", "nicotine", "vape"],
  },
  {
    slug: "alcohol",
    category: "social history",
    finding: "Alcohol use",
    keywords: ["alcohol", "drink", "beer", "wine", "liquor"],
  },
];

/** Female patients of childbearing age. */
const CHILDBEARING_ITEMS: StandardItemDefinition[] = [
  {
    slug: "contraceptive-pill",
    category: "gynecological/reproductive",
    finding: "Contraceptive pill",
    keywords: ["contracept", "birth control", "pill"],
  },
  {
    slug: "possible-pregnancy",
    category: "gynecological/reproductive",
    finding: "Possible pregnancy or last menstrual period",
    keywords: ["pregnan", "period", "menstrua"],
  },
];

function isDuplicatedByCase(
  definition: StandardItemDefinition,
  caseItems: ChecklistItem[],
): boolean {
  return caseItems.some((item) => {
    if (item.category !== definition.category) {
      return false;
    }

    if (definition.categoryCoversTopic) {
      return true;
    }

    const finding = item.finding.toLowerCase();
    return definition.keywords.some((keyword) => finding.includes(keyword));
  });
}

function standardDefinitions(record: MedicalRecord): StandardItemDefinition[] {
  if (record.sex === "female" && record.age >= 15 && record.age <= 50) {
    return [...EVERYONE_ITEMS, ...CHILDBEARING_ITEMS];
  }

  return EVERYONE_ITEMS;
}

/**
 * Standard history questions for every session, filtered by the record's
 * demographics (for example the contraceptive pill and possible pregnancy for
 * female patients of childbearing age). Uses the shared CHECKLIST_CATEGORIES.
 *
 * Standard questions that a case item in the same category already covers are
 * left out so a duplicated question is not scored twice.
 */
export function standardChecklist(record: MedicalRecord): ChecklistItem[] {
  return standardDefinitions(record)
    .filter((definition) => !isDuplicatedByCase(definition, record.checklist))
    .map((definition) => ({
      id: `standard:${definition.slug}`,
      category: definition.category,
      finding: definition.finding,
    }));
}

/** Case checklist first, then the standard questions that remain. */
export function buildChecklist(record: MedicalRecord): ChecklistEntry[] {
  const caseEntries: ChecklistEntry[] = record.checklist.map((item) => ({
    itemId: item.id,
    source: "case",
    category: item.category,
    finding: item.finding,
  }));

  const standardEntries: ChecklistEntry[] = standardChecklist(record).map((item) => ({
    itemId: item.id,
    source: "standard",
    category: item.category,
    finding: item.finding,
  }));

  return [...caseEntries, ...standardEntries];
}

/** Human-readable label for the "forgotten questions" list. */
export function forgottenLabel(entry: ChecklistEntry): string {
  if (entry.source === "standard") {
    return `${entry.finding} not asked`;
  }

  return `Not asked: ${entry.finding}`;
}
