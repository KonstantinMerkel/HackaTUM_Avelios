import {
  CHECKLIST_CATEGORIES,
  ComplexitySchema,
  NewMedicalRecordSchema,
  SexSchema,
  expectedDurationForComplexity,
  hardLimitForComplexity,
  type ChecklistItem,
  type Complexity,
  type NewMedicalRecord,
  type Sex,
} from "@app/shared";
import { CaseImportError } from "./errors.js";
import { normaliseText } from "./hash.js";

type SectionKey =
  | "source"
  | "age"
  | "sex"
  | "complexity"
  | "briefing"
  | "chiefComplaint"
  | "historyOfPresentIllness"
  | "preExistingConditions"
  | "medication"
  | "allergies"
  | "familyHistory"
  | "socialHistory"
  | "topics"
  | "diagnosis"
  | "checklist";

const SECTION_LABELS: Record<string, SectionKey> = {
  source: "source",
  age: "age",
  sex: "sex",
  complexity: "complexity",
  briefing: "briefing",
  "chief complaint": "chiefComplaint",
  "presenting complaint": "chiefComplaint",
  "reason for visit": "chiefComplaint",
  "history of present illness": "historyOfPresentIllness",
  hpi: "historyOfPresentIllness",
  "pre-existing conditions": "preExistingConditions",
  "preexisting conditions": "preExistingConditions",
  "past medical history": "preExistingConditions",
  medication: "medication",
  medications: "medication",
  allergies: "allergies",
  allergy: "allergies",
  "family history": "familyHistory",
  "social history": "socialHistory",
  topics: "topics",
  tags: "topics",
  diagnosis: "diagnosis",
  checklist: "checklist",
};

const REQUIRED_SECTIONS: Array<[SectionKey, string]> = [
  ["age", "Age"],
  ["sex", "Sex"],
  ["complexity", "Complexity"],
  ["briefing", "Briefing"],
  ["chiefComplaint", "Chief complaint"],
  ["historyOfPresentIllness", "History of present illness"],
  ["topics", "Topics"],
  ["diagnosis", "Diagnosis"],
  ["checklist", "Checklist"],
];

const CATEGORY_ALIASES: Record<string, string> = {
  "gynaecological/reproductive": "gynecological/reproductive",
  "gyn/reproductive": "gynecological/reproductive",
  "reproductive history": "gynecological/reproductive",
  "review of systems (ros)": "review of systems",
  ros: "review of systems",
};

interface RawSection {
  key: SectionKey;
  lines: string[];
}

function labelKey(label: string): SectionKey | undefined {
  const normalised = normaliseText(label.toLowerCase()).replace(/\.$/, "");
  return SECTION_LABELS[normalised];
}

function stripBullet(line: string): string {
  return line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
}

function scalar(section: RawSection | undefined): string {
  if (!section) {
    return "";
  }

  return normaliseText(section.lines.map(stripBullet).join(" "));
}

function listValues(section: RawSection | undefined): string[] {
  if (!section) {
    return [];
  }

  const rawItems = section.lines
    .flatMap((line) => line.split(";"))
    .map(stripBullet)
    .filter((item) => item.length > 0);

  const values = rawItems.filter((item) => {
    const normalised = item.toLowerCase();
    return !["none", "none known", "no known allergies", "nil", "n/a", "no"].includes(normalised);
  });

  return values.map(normaliseText);
}

function parseAge(raw: string): number {
  const match = /^(\d{1,3})$/.exec(raw);

  if (!match) {
    throw new CaseImportError(`Age must be a whole number, got "${raw || "nothing"}"`);
  }

  const age = Number(match[1]);

  if (age < 0 || age > 130) {
    throw new CaseImportError(`Age must be between 0 and 130, got ${age}`);
  }

  return age;
}

function parseSex(raw: string): Sex {
  const normalised = raw.toLowerCase();
  const aliases: Record<string, string> = {
    m: "male",
    man: "male",
    f: "female",
    woman: "female",
    "non-binary": "diverse",
    nonbinary: "diverse",
    other: "diverse",
  };
  const candidate = aliases[normalised] ?? normalised;
  const parsed = SexSchema.safeParse(candidate);

  if (!parsed.success) {
    throw new CaseImportError(
      `Sex must be one of male, female, diverse, got "${raw || "nothing"}"`,
    );
  }

  return parsed.data;
}

function parseComplexity(raw: string): Complexity {
  const candidate = raw.toLowerCase() === "moderate" ? "medium" : raw.toLowerCase();
  const parsed = ComplexitySchema.safeParse(candidate);

  if (!parsed.success) {
    throw new CaseImportError(
      `Complexity must be one of low, medium, high, got "${raw || "nothing"}"`,
    );
  }

  return parsed.data;
}

function normaliseCategory(raw: string): string {
  const normalised = normaliseText(raw.toLowerCase().replace(/[_-]/g, " "));
  return CATEGORY_ALIASES[normalised] ?? normalised;
}

function parseChecklist(section: RawSection | undefined): ChecklistItem[] {
  if (!section) {
    return [];
  }

  const items: ChecklistItem[] = [];

  for (const line of section.lines) {
    const item = stripBullet(line);

    if (!item) {
      continue;
    }

    const match = /^\[([^\]]+)\]\s*(.+)$/.exec(item);

    if (!match) {
      throw new CaseImportError(
        `Checklist item "${item}" must use the form "- [category] finding"`,
      );
    }

    const category = normaliseCategory(match[1] ?? "");
    const finding = normaliseText(match[2] ?? "");

    if (!(CHECKLIST_CATEGORIES as readonly string[]).includes(category)) {
      throw new CaseImportError(
        `Unknown checklist category "${match[1]}". Use one of: ${CHECKLIST_CATEGORIES.join(", ")}`,
      );
    }

    if (!finding) {
      throw new CaseImportError(`Checklist item in category "${category}" has no finding`);
    }

    items.push({
      id: `${category.replace(/[^a-z0-9]+/g, "-")}-${items.length + 1}`,
      category,
      finding,
    });
  }

  return items;
}

function slugTopics(section: RawSection | undefined): string[] {
  if (!section) {
    return [];
  }

  return section.lines
    .flatMap((line) => stripBullet(line).split(","))
    .map((topic) => normaliseText(topic).toLowerCase())
    .filter((topic) => topic.length > 0);
}

/**
 * Parses the fixed case-file format documented in FORMAT.md. Throws a
 * CaseImportError with a human-readable message on malformed input, which lets
 * the caller fall back to LLM extraction.
 */
export function parseCaseFile(text: string, options: { source?: string } = {}): NewMedicalRecord {
  const sections: RawSection[] = [];
  let current: RawSection | undefined;

  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    const labelled = /^([A-Za-z][A-Za-z0-9 /().'-]{0,60}):\s*(.*)$/.exec(line);
    const key = labelled ? labelKey(labelled[1] ?? "") : undefined;

    if (labelled && key) {
      current = { key, lines: labelled[2] ? [labelled[2]] : [] };
      sections.push(current);
      continue;
    }

    if (current) {
      current.lines.push(line);
    }
  }

  const byKey = new Map<SectionKey, RawSection>();
  for (const section of sections) {
    const previous = byKey.get(section.key);

    if (previous) {
      previous.lines.push(...section.lines);
    } else {
      byKey.set(section.key, { key: section.key, lines: [...section.lines] });
    }
  }

  const missing = REQUIRED_SECTIONS.filter(([key]) => {
    if (key === "checklist") {
      return parseChecklist(byKey.get(key)).length === 0;
    }

    return scalar(byKey.get(key)).length === 0 && listValues(byKey.get(key)).length === 0;
  }).map(([, label]) => label);

  if (missing.length > 0) {
    throw new CaseImportError(`Case file is missing required sections: ${missing.join(", ")}`);
  }

  const complexity = parseComplexity(scalar(byKey.get("complexity")));
  const source = normaliseText(options.source ?? scalar(byKey.get("source"))) || "case-file";

  const record: NewMedicalRecord = {
    source,
    age: parseAge(scalar(byKey.get("age"))),
    sex: parseSex(scalar(byKey.get("sex"))),
    chiefComplaint: scalar(byKey.get("chiefComplaint")),
    historyOfPresentIllness: scalar(byKey.get("historyOfPresentIllness")),
    preExistingConditions: listValues(byKey.get("preExistingConditions")),
    medication: listValues(byKey.get("medication")),
    allergies: listValues(byKey.get("allergies")),
    familyHistory: listValues(byKey.get("familyHistory")),
    socialHistory: listValues(byKey.get("socialHistory")),
    diagnosis: scalar(byKey.get("diagnosis")),
    topics: slugTopics(byKey.get("topics")),
    complexity,
    expectedDurationMinutes: expectedDurationForComplexity(complexity),
    hardLimitMinutes: hardLimitForComplexity(complexity),
    briefing: scalar(byKey.get("briefing")),
    checklist: parseChecklist(byKey.get("checklist")),
    investigations: [],
  };

  const validated = NewMedicalRecordSchema.safeParse(record);

  if (!validated.success) {
    const details = validated.error.issues
      .map((issue) => `${issue.path.join(".") || "record"}: ${issue.message}`)
      .join("; ");
    throw new CaseImportError(`Parsed case file is invalid: ${details}`);
  }

  return validated.data;
}
