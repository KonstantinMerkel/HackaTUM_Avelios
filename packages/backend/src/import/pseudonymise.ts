import type { NewMedicalRecord, NewPersona } from "@app/shared";

/**
 * Placeholders are deliberately generic and stable: the same identifier is
 * always replaced by the same token, so deduplication still works after
 * pseudonymisation.
 */
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const PHONE_PATTERNS = [
  /\+\d{1,3}[\s./-]?(?:\(?\d{1,4}\)?[\s./-]?){2,5}\d{2,4}\b/g,
  /\b\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g,
  /\b0\d{2,4}[\s/-]\d{3,5}[\s/-]?\d{2,4}\b/g,
];

const STREET_PATTERN =
  /\b\d{1,4}\s+[A-Z][A-Za-z]*(?:\s+[A-Z][A-Za-z]*){0,3}\s+(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Boulevard|Blvd|Drive|Dr|Court|Ct|Place|Pl|Way|Weg|Gasse|Strasse)\b\.?/g;

const DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g,
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b/gi,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December),?\s+\d{4}\b/gi,
];

const TITLE_PATTERN = /\b(Mr|Mrs|Ms|Miss|Mx|Dr|Prof)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g;

const LABELLED_VALUE = (label: string, replacement: string) =>
  new RegExp(
    `\\b(${label})\\s*:\\s*[^\\n,;]+?(?=[.;]?\\s+[A-Za-z][A-Za-z /()-]{0,30}:|[.;]?(?:\\n|$))`,
    "gi",
  );

/**
 * Replaces direct identifiers in free text with stable placeholders.
 * Deterministic so that deduplication still works after pseudonymisation.
 */
export function pseudonymise(text: string): string {
  let result = text;

  result = result.replace(LABELLED_VALUE("date of birth|dob", "[date]"), "$1: [date]");
  result = result.replace(
    LABELLED_VALUE("patient name|full name|first name|last name|surname|name", "[name]"),
    "$1: [name]",
  );
  result = result.replace(EMAIL_PATTERN, "[email]");

  for (const pattern of PHONE_PATTERNS) {
    result = result.replace(pattern, "[phone]");
  }

  result = result.replace(
    LABELLED_VALUE("address|lives at|residing at|residence", "[address]"),
    "$1: [address]",
  );
  result = result.replace(STREET_PATTERN, "[address]");
  result = result.replace(
    LABELLED_VALUE("city|town|place of birth|birthplace", "[place]"),
    "$1: [place]",
  );
  result = result.replace(
    LABELLED_VALUE(
      "patient id|insurance number|insurance id|social security number|medical record number|mrn|id",
      "[id]",
    ),
    "$1: [id]",
  );

  for (const pattern of DATE_PATTERNS) {
    result = result.replace(pattern, "[date]");
  }

  result = result.replace(TITLE_PATTERN, "$1 [name]");

  return result;
}

/** Age mentions in prose are shifted together with the stored age. */
function shiftAgeMentions(text: string, age: number, delta: number): string {
  if (delta === 0) {
    return text;
  }

  const shifted = age + delta;

  return text
    .replace(/\b(\d{1,3})(?=[- ]year[- ]old\b)/gi, (match, digits: string) =>
      Number(digits) === age ? String(shifted) : match,
    )
    .replace(/\b(aged|age)\s+(\d{1,3})\b/gi, (match, label: string, digits: string) =>
      Number(digits) === age ? `${label} ${shifted}` : match,
    );
}

/**
 * Applies pseudonymisation to every free-text field of a record. Diagnosis,
 * topics, sex and complexity are kept: they are medical content, not
 * identifiers. Age is only shifted later, together with its mentions.
 */
export function pseudonymiseRecord(record: NewMedicalRecord): NewMedicalRecord {
  return {
    ...record,
    chiefComplaint: pseudonymise(record.chiefComplaint),
    historyOfPresentIllness: pseudonymise(record.historyOfPresentIllness),
    preExistingConditions: record.preExistingConditions.map(pseudonymise),
    medication: record.medication.map(pseudonymise),
    allergies: record.allergies.map(pseudonymise),
    familyHistory: record.familyHistory.map(pseudonymise),
    socialHistory: record.socialHistory.map(pseudonymise),
    diagnosis: pseudonymise(record.diagnosis),
    briefing: pseudonymise(record.briefing),
    checklist: record.checklist.map((item) => ({ ...item, finding: pseudonymise(item.finding) })),
  };
}

/** Shifts the age by `offset` and keeps age mentions in the prose consistent. */
export function shiftRecordAge(record: NewMedicalRecord, offset: number): NewMedicalRecord {
  const age = Math.min(130, Math.max(0, record.age + offset));
  const delta = age - record.age;

  if (delta === 0) {
    return { ...record, age };
  }

  const shift = (text: string) => shiftAgeMentions(text, record.age, delta);

  return {
    ...record,
    age,
    chiefComplaint: shift(record.chiefComplaint),
    historyOfPresentIllness: shift(record.historyOfPresentIllness),
    preExistingConditions: record.preExistingConditions.map(shift),
    medication: record.medication.map(shift),
    allergies: record.allergies.map(shift),
    familyHistory: record.familyHistory.map(shift),
    socialHistory: record.socialHistory.map(shift),
    diagnosis: shift(record.diagnosis),
    briefing: shift(record.briefing),
    checklist: record.checklist.map((item) => ({ ...item, finding: shift(item.finding) })),
  };
}

export function pseudonymisePersona(persona: NewPersona): NewPersona {
  return {
    ...persona,
    personalityTraits: persona.personalityTraits.map(pseudonymise),
    baselineEmotion: pseudonymise(persona.baselineEmotion),
    speechStyle: pseudonymise(persona.speechStyle),
    concerns: persona.concerns.map(pseudonymise),
  };
}
