import {
  CHECKLIST_CATEGORIES,
  expectedDurationForComplexity,
  hardLimitForComplexity,
  type ChecklistItem,
  type Complexity,
  type NewMedicalRecord,
  type Sex,
} from "@app/shared";
import { getMockHandler, registerMockHandler, type MockHandler } from "../llm/index.js";
import { normaliseText } from "./hash.js";
import { INVESTIGATIONS_TASK_MARKER, mockInvestigations } from "./investigations-data.js";

const SECTION_NAMES = [
  "CASE FILE",
  "Source",
  "Age",
  "Sex",
  "Complexity",
  "Briefing",
  "Chief complaint",
  "Presenting complaint",
  "History of present illness",
  "HPI",
  "Pre-existing conditions",
  "Past medical history",
  "Medication",
  "Medications",
  "Allergies",
  "Family history",
  "Social history",
  "Topics",
  "Tags",
  "Diagnosis",
  "Checklist",
];

const SECTION_BOUNDARY = SECTION_NAMES.join("|");

/** Reads a labelled block up to the next known label. */
function section(text: string, labels: string[]): string {
  const pattern = new RegExp(
    `(?:^|\\n)\\s*(?:${labels.join("|")})\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*(?:${SECTION_BOUNDARY})\\s*:|$)`,
    "i",
  );
  return pattern.exec(text)?.[1]?.trim() ?? "";
}

function listSection(text: string, labels: string[]): string[] {
  return section(text, labels)
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 0 && !/^(none|none known|no known allergies|nil|n\/a)$/i.test(line))
    .map(normaliseText);
}

function parseSex(raw: string): Sex {
  const value = raw.toLowerCase();
  if (["female", "f", "woman"].includes(value)) return "female";
  if (["male", "m", "man"].includes(value)) return "male";
  return "diverse";
}

function parseComplexity(raw: string): Complexity {
  const value = raw.toLowerCase();
  if (value === "high") return "high";
  if (value === "low") return "low";
  return "medium";
}

function looseChecklist(text: string, chiefComplaint: string): ChecklistItem[] {
  const categories = CHECKLIST_CATEGORIES as readonly string[];
  const items: ChecklistItem[] = [];

  for (const line of section(text, ["Checklist"]).split("\n")) {
    const match = /^\s*[-*]?\s*\[([^\]]+)\]\s*(.+)$/.exec(line);

    if (!match) {
      continue;
    }

    const category = (match[1] ?? "").toLowerCase().trim();
    const normalisedCategory = categories.includes(category) ? category : "current complaint";
    const finding = normaliseText(match[2] ?? "");

    if (!finding) {
      continue;
    }

    items.push({
      id: `${normalisedCategory.replace(/[^a-z0-9]+/g, "-")}-${items.length + 1}`,
      category: normalisedCategory,
      finding,
    });
  }

  if (items.length === 0) {
    items.push({
      id: "current-complaint-1",
      category: "current complaint",
      finding: chiefComplaint,
    });
  }

  return items;
}

/**
 * Best-effort deterministic extraction used by the mock LLM. It keeps any
 * labelled fields that are present and fills the rest from the raw text, so a
 * PDF import without GROQ_API_KEY still produces a usable record.
 */
export function mockExtractRecord(text: string, source = "unstructured-case-file"): NewMedicalRecord {
  const ageMatch = /(?:^|\n)\s*(?:Age|Aged)\s*[:\s]\s*(\d{1,3})/i.exec(text) ?? /\b(\d{1,3})[- ]year[- ]old\b/i.exec(text);
  const parsedAge = Number(ageMatch?.[1] ?? 45);
  const complexity = parseComplexity(section(text, ["Complexity"]));
  const chiefComplaint =
    normaliseText(section(text, ["Chief complaint", "Presenting complaint"])) ||
    normaliseText(text.split("\n").find((line) => line.trim().length > 0) ?? "") ||
    "Unclear complaint";
  const history =
    normaliseText(section(text, ["History of present illness", "HPI"])) ||
    normaliseText(text).slice(0, 500) ||
    "No history could be extracted.";
  const topics = listSection(text, ["Topics", "Tags"])
    .flatMap((value) => value.split(","))
    .map((value) => normaliseText(value).toLowerCase())
    .filter((value) => value.length > 0);
  const diagnosis = normaliseText(section(text, ["Diagnosis"])) || "Unspecified diagnosis";

  return {
    source,
    age: Math.min(130, Math.max(0, parsedAge)),
    sex: parseSex(section(text, ["Sex"])),
    chiefComplaint,
    historyOfPresentIllness: history,
    preExistingConditions: listSection(text, ["Pre-existing conditions", "Past medical history"]),
    medication: listSection(text, ["Medication", "Medications"]),
    allergies: listSection(text, ["Allergies", "Allergy"]),
    familyHistory: listSection(text, ["Family history"]),
    socialHistory: listSection(text, ["Social history"]),
    diagnosis,
    topics: topics.length > 0 ? topics : ["unstructured case"],
    complexity,
    expectedDurationMinutes: expectedDurationForComplexity(complexity),
    hardLimitMinutes: hardLimitForComplexity(complexity),
    briefing:
      normaliseText(section(text, ["Briefing"])) ||
      `A patient presents with: ${chiefComplaint.toLowerCase()}.`,
    checklist: looseChecklist(text, chiefComplaint),
    investigations: [],
  };
}

const handler: MockHandler = (messages) => {
  if (messages.some((message) => message.role === "system" && message.content.includes(INVESTIGATIONS_TASK_MARKER))) {
    const user = messages.find((message) => message.role === "user")?.content ?? "";
    const caseJson = /CASE:\n([\s\S]*?)\n\nCATALOGUE:/.exec(user)?.[1] ?? "{}";

    try {
      return { investigations: mockInvestigations(JSON.parse(caseJson) as Record<string, unknown>) };
    } catch {
      return { investigations: mockInvestigations({}) };
    }
  }

  const text = messages
    .filter((message) => message.role === "user")
    .map((message) => message.content)
    .join("\n");
  const source = /^SOURCE:\s*(.+)$/im.exec(text)?.[1]?.trim();
  const body = text.replace(/^SOURCE:[^\n]*\n---\n/, "");

  return mockExtractRecord(body, source);
};

/** Idempotently registers the deterministic extractor handler. */
export function registerImportMockHandler(): void {
  if (getMockHandler("extractor") === handler) {
    return;
  }

  registerMockHandler("extractor", handler);
}

if (process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY) {
  registerImportMockHandler();
}
