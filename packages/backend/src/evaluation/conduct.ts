import type { TranscriptLine } from "./analysis.js";

/**
 * Deterministic conduct checks shared by the metric layer and the mock
 * evaluator. They never replace the LLM judgement of empathy; they make sure
 * that rudeness, dismissiveness and off-topic or gibberish turns are visible to
 * the scoring rules even when the model returns no markers.
 */

export type ConductKind = "rude" | "off-topic" | "gibberish";

/** How a student turn comes across, independent of who judged it. */
export type Tone = "empathic" | "neutral" | "dismissive" | "rude" | "irrelevant";

/** The NURSE response element a student turn uses, if any. */
export type NurseElement =
  | "naming"
  | "understanding"
  | "respecting"
  | "supporting"
  | "exploring"
  | "none";

export interface ConductFlag {
  utteranceId: string;
  kind: ConductKind;
  note: string;
}

/** A substantive student turn carries at least this many words. */
export const MEANINGFUL_TURN_WORDS = 3;

/** Below this number of substantive student turns, metrics are capped. */
export const MIN_EVIDENCE_TURNS = 3;

const RUDE_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bwhatever\b/i, label: "dismissive" },
  { pattern: /\b(i\s+)?(don'?t|do not)\s+care\b/i, label: "dismissive" },
  {
    pattern: /\bstop\s+(whin\w*|complain\w*|cry\w*|moan\w*|being)\b/i,
    label: "dismissive",
  },
  { pattern: /\bhurry\s+up\b/i, label: "rushed" },
  { pattern: /\bshut\s+up\b/i, label: "rude" },
  { pattern: /\bjust\s+answer\b/i, label: "rushed" },
  { pattern: /\bnot\s+my\s+problem\b/i, label: "rude" },
  { pattern: /\bwho\s+cares\b/i, label: "dismissive" },
  { pattern: /\bget\s+over\s+it\b/i, label: "dismissive" },
  { pattern: /\bcalm\s+down\b/i, label: "dismissive" },
  { pattern: /\bwast(e|ing)\s+(my\s+)?time\b/i, label: "rushed" },
  { pattern: /\bi\s+(don'?t|do not)\s+have\s+time\b/i, label: "rushed" },
  { pattern: /\bannoying\b/i, label: "rude" },
  { pattern: /\bstupid\b/i, label: "rude" },
  { pattern: /\bidiot\b/i, label: "rude" },
  { pattern: /\b(that'?s|this\s+is)\s+(nonsense|rubbish|pointless)\b/i, label: "rude" },
  { pattern: /\bdoesn'?t\s+matter\b/i, label: "dismissive" },
  // "Just tell me." rushes; "just tell me so I can help" or "... if anything
  // worries you" invites the patient to speak and is not flagged.
  {
    pattern: /\bjust\s+tell\s+me\b(?![\s,]+(so|if|whenever|when|anything|what(ever)?|how)\b)/i,
    label: "rushed",
  },
  { pattern: /\bcome\s+on\b/i, label: "dismissive" },
  { pattern: /\b(yeah|yea|sure)\s+right\b/i, label: "mocking" },
  { pattern: /\b(lol|haha)\b/i, label: "mocking" },
  { pattern: /\bare\s+you\s+serious\b|\bseriously\?/i, label: "mocking" },
  { pattern: /\bare\s+you\s+done\b/i, label: "rushed" },
  { pattern: /\bhow\s+(much\s+)?longer\b/i, label: "rushed" },
  { pattern: /\bcan\s+we\s+(just\s+)?finish\b/i, label: "rushed" },
];

const OFF_TOPIC_PATTERN =
  /\b(pizza|favourite\s+(food|meal|movie|film|song)|favorite\s+(food|meal|movie|film|song)|do\s+you\s+like\s+(cats?|dogs?)|(cat|dog|pet)\s+(name|trick)|weather|football|soccer|basketball|movie|film|music|song|hobby|moon|banana|helicopter|joke|video\s*game|netflix|celebrity|lottery)\b/i;

/**
 * NURSE responses that count as addressing an emotion: naming, understanding,
 * respecting, supporting or exploring. Plain questions and advice do not.
 */
const NURSE_PATTERN =
  /\b(i understand|understand (that|how)|i hear you|that sounds|sounds (hard|tough|difficult|scary|frightening|worrying|awful)|i can (see|imagine)|i'?m sorry|sorry (to hear|about)|must be (hard|tough|difficult|scary|frightening|worrying|awful|a lot)|how (are you|do you) feel|how are you feeling|what worries you|what concerns you|tell me more|i'?m here|we (will|can) (get through|take|go|work)|let'?s (take|go|work)|take your time|you'?re safe|thank you for (sharing|telling me)|i appreciate|it makes sense|that'?s (hard|tough|difficult|scary|frightening|worrying))\b/i;

const KEYBOARD_MASH = new Set([
  "asdf",
  "asdfg",
  "qwerty",
  "zxcv",
  "zxcvb",
  "blah",
  "blahblah",
  "lorem",
  "ipsum",
  "xyzzy",
  "hjkl",
  "uiop",
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Words that cannot be read as English: no vowels, long consonant runs or keyboard mashing. */
export function gibberishWords(text: string): string[] {
  return words(text).filter((word) => {
    if (word.length < 4) {
      return false;
    }

    if (KEYBOARD_MASH.has(word)) {
      return true;
    }

    if (!/^[a-z]+$/.test(word)) {
      return false;
    }

    if (!/[aeiouy]/.test(word)) {
      return true;
    }

    if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(word)) {
      return true;
    }

    return /(.)\1{3,}/.test(word);
  });
}

export function isOffTopicText(text: string): boolean {
  return OFF_TOPIC_PATTERN.test(text);
}

export function rudeLabel(text: string): string | undefined {
  return RUDE_PATTERNS.find((entry) => entry.pattern.test(text))?.label;
}

/** True when a turn is rude, unintelligible or unrelated to the consultation. */
export function isDisengaged(text: string): boolean {
  return (
    rudeLabel(text) !== undefined ||
    gibberishWords(text).length > 0 ||
    isOffTopicText(text)
  );
}

/** True when a student reply explicitly uses a NURSE element. */
export function matchesNurseResponse(text: string): boolean {
  return !isDisengaged(text) && NURSE_PATTERN.test(text);
}

const NURSE_ELEMENT_PATTERNS: { element: Exclude<NurseElement, "none">; pattern: RegExp }[] = [
  {
    element: "exploring",
    pattern:
      /\b(how (are you|do you) feel|how are you feeling|what (worries|concerns) you|tell me more|can you tell me more|what (is|was) that like|how does that make you feel)\b/i,
  },
  {
    element: "naming",
    pattern:
      /\b(you (must|might|may) (be )?(feel|feeling|worried|scared|afraid|upset|angry|sad)|you seem|you sound|it sounds like you('| a)re feeling)\b/i,
  },
  {
    element: "supporting",
    pattern:
      /\b(i'?m here|we (will|can) (get through|take|go|work)|let'?s (take|go|work)|take your time|you'?re safe|you are safe)\b/i,
  },
  {
    element: "respecting",
    pattern:
      /\b(thank you for (sharing|telling me)|i appreciate|it makes sense|that makes sense|you'?re right|i respect)\b/i,
  },
  {
    element: "understanding",
    pattern:
      /\b(i understand|understand (that|how)|i hear you|that sounds|sounds (hard|tough|difficult|scary|frightening|worrying|awful)|i can (see|imagine)|i'?m sorry|sorry (to hear|about)|must be (hard|tough|difficult|scary|frightening|worrying|awful|a lot))\b/i,
  },
];

/**
 * Classifies the NURSE element a turn uses. Only turns that pass the shared
 * NURSE gate qualify, so this matches `matchesNurseResponse` exactly.
 */
export function classifyNurseElement(text: string): NurseElement {
  if (!matchesNurseResponse(text)) {
    return "none";
  }

  return NURSE_ELEMENT_PATTERNS.find((entry) => entry.pattern.test(text))?.element ?? "understanding";
}

/**
 * Coarse tone for provider-neutral signals. Deterministic and conservative: a
 * dismissive turn stays dismissive even when it also contains a kind phrase.
 */
export function classifyTone(text: string): Tone {
  const label = rudeLabel(text);

  if (label) {
    return label === "dismissive" ? "dismissive" : "rude";
  }

  if (gibberishWords(text).length > 0 || isOffTopicText(text)) {
    return "irrelevant";
  }

  return matchesNurseResponse(text) ? "empathic" : "neutral";
}

function excerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed;
}

/** Subject-verb style student turns that give a metric something to judge. */
export function meaningfulStudentTurns(transcript: TranscriptLine[]): TranscriptLine[] {
  return transcript.filter((line) => {
    if (line.speaker !== "student") {
      return false;
    }

    const count = words(line.text).length;
    return count >= MEANINGFUL_TURN_WORDS && gibberishWords(line.text).length === 0;
  });
}

/** Flags rude, off-topic and gibberish student utterances, one per turn. */
export function detectConduct(transcript: TranscriptLine[]): ConductFlag[] {
  const flags: ConductFlag[] = [];

  for (const line of transcript) {
    if (line.speaker !== "student") {
      continue;
    }

    const label = rudeLabel(line.text);

    if (label) {
      flags.push({
        utteranceId: line.id,
        kind: "rude",
        note: `The student was ${label} here: "${excerpt(line.text)}"`,
      });
      continue;
    }

    const gibberish = gibberishWords(line.text);

    if (gibberish.length > 0) {
      flags.push({
        utteranceId: line.id,
        kind: "gibberish",
        note: `This turn is not intelligible ("${gibberish.join('", "')}"): "${excerpt(line.text)}"`,
      });
      continue;
    }

    if (isOffTopicText(line.text)) {
      flags.push({
        utteranceId: line.id,
        kind: "off-topic",
        note: `This turn is unrelated to the consultation: "${excerpt(line.text)}"`,
      });
    }
  }

  return flags;
}
