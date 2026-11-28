import { z } from "zod";
import type {
  DecisionAnswers,
  DecisionClient,
  DecisionQuestion,
  DecideOptions,
} from "./client.js";

const DEFAULT_BASE_URL = "https://api.typesafe.ai";
const DEFAULT_MODEL = "jev-1.14.0";
const DEFAULT_TIMEOUT_MS = 15_000;
const RETRY_BACKOFF_MS = 250;
const MAX_RETRY_DELAY_MS = 5_000;
/**
 * Above this request size the adapter opts into TypeSafe's long-context mode,
 * because the default per-request budget is 64k tokens.
 */
const LONG_CONTEXT_THRESHOLD_CHARS = 24_000;

/**
 * A failed decision request: HTTP error, timeout, aborted call, or a response
 * that does not match the requested questions.
 */
export class DecisionError extends Error {
  readonly status: number | undefined;

  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DecisionError";
    this.status = options?.status;
  }
}

export interface JevDeciderOptions {
  /** Defaults to TYPESAFE_API_KEY. */
  apiKey?: string;
  /** Defaults to JEV_MODEL, then jev-1.14.0. */
  model?: string;
  /** Defaults to TYPESAFE_BASE_URL, then https://api.typesafe.ai. */
  baseUrl?: string;
  /** Wall-clock budget for one decide call, including a retry. Defaults to 15s. */
  timeoutMs?: number;
}

const FiniteNumber = z
  .number()
  .refine((value) => Number.isFinite(value), { message: "expected a finite number" });

const UnitNumber = FiniteNumber.refine((value) => value >= 0 && value <= 1, {
  message: "expected a number between 0 and 1",
});

const NoulAnswerSchema = z.object({
  type: z.literal("noul"),
  noul: UnitNumber,
});

const ChoiceAnswerSchema = z.object({
  type: z.literal("choice"),
  choice: z.string(),
  probabilities: z.record(z.string(), UnitNumber),
  confidence: UnitNumber,
});

const ScoreAnswerSchema = z.object({
  type: z.literal("score"),
  score: FiniteNumber,
  legend: z.record(z.string(), z.string()),
  probabilities: z.record(z.string(), UnitNumber),
  confidence: UnitNumber,
});

const AnswerSchema = z.discriminatedUnion("type", [
  NoulAnswerSchema,
  ChoiceAnswerSchema,
  ScoreAnswerSchema,
]);

const ResponseSchema = z
  .object({
    model: z.string(),
    answers: z.record(z.string(), AnswerSchema),
    usage: z
      .object({
        input_tokens: FiniteNumber,
        output_tokens: FiniteNumber,
      })
      .loose(),
  })
  .loose();

type ParsedAnswer = z.infer<typeof AnswerSchema>;

function resolveBaseUrl(baseUrl: string | undefined): string {
  const value = baseUrl ?? process.env.TYPESAFE_BASE_URL ?? DEFAULT_BASE_URL;
  return value.replace(/\/+$/, "");
}

function resolveModel(model: string | undefined): string {
  return model ?? process.env.JEV_MODEL ?? DEFAULT_MODEL;
}

function excerpt(value: unknown, limit = 400): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateInstructions(id: string, instructions: unknown): void {
  if (typeof instructions === "string") {
    if (!instructions.trim()) {
      throw new DecisionError(`Invalid decision question "${id}": instructions are empty`);
    }

    return;
  }

  if (Array.isArray(instructions)) {
    if (instructions.length === 0) {
      throw new DecisionError(`Invalid decision question "${id}": instructions are empty`);
    }

    return;
  }

  if (isPlainObject(instructions)) {
    if (Object.keys(instructions).length === 0) {
      throw new DecisionError(`Invalid decision question "${id}": instructions are empty`);
    }

    return;
  }

  throw new DecisionError(
    `Invalid decision question "${id}": instructions must be a string, object, or array`,
  );
}

function validateQuestion(id: string, question: DecisionQuestion): void {
  validateInstructions(id, question.instructions);

  switch (question.type) {
    case "noul": {
      if (question.criteria === undefined) {
        return;
      }

      const { true: truthy, false: falsy } = question.criteria;

      if (
        typeof truthy !== "string" ||
        !truthy.trim() ||
        typeof falsy !== "string" ||
        !falsy.trim()
      ) {
        throw new DecisionError(
          `Invalid decision question "${id}": noul criteria need non-empty true and false descriptions`,
        );
      }

      return;
    }

    case "choice": {
      if (!isPlainObject(question.criteria)) {
        throw new DecisionError(
          `Invalid decision question "${id}": choice criteria must be an object`,
        );
      }

      const options = Object.keys(question.criteria);

      if (options.length < 2) {
        throw new DecisionError(
          `Invalid decision question "${id}": choice criteria need at least 2 options`,
        );
      }

      for (const option of options) {
        const description = question.criteria[option];

        if (!option.trim()) {
          throw new DecisionError(
            `Invalid decision question "${id}": choice options need non-empty names`,
          );
        }

        if (description !== null && (typeof description !== "string" || !description.trim())) {
          throw new DecisionError(
            `Invalid decision question "${id}": choice option "${option}" needs a description or null`,
          );
        }
      }

      return;
    }

    case "score": {
      if (!Array.isArray(question.criteria)) {
        throw new DecisionError(
          `Invalid decision question "${id}": score criteria must be an array of levels`,
        );
      }

      if (question.criteria.length < 2 || question.criteria.length > 10) {
        throw new DecisionError(
          `Invalid decision question "${id}": score criteria need 2 to 10 levels`,
        );
      }

      for (const level of question.criteria) {
        if (typeof level !== "string" || !level.trim()) {
          throw new DecisionError(
            `Invalid decision question "${id}": score levels need non-empty descriptions`,
          );
        }
      }

      return;
    }

    default: {
      const unknown: never = question;
      throw new DecisionError(
        `Invalid decision question "${id}": unsupported type ${String(unknown)}`,
      );
    }
  }
}

function validateAnswer(id: string, question: DecisionQuestion, answer: ParsedAnswer): void {
  if (answer.type !== question.type) {
    throw new DecisionError(
      `TypeSafe returned a ${answer.type} answer for ${question.type} question "${id}"`,
    );
  }

  switch (question.type) {
    case "noul":
      return;

    case "choice": {
      const choiceAnswer = answer as Extract<ParsedAnswer, { type: "choice" }>;
      const options = Object.keys(question.criteria);

      if (!options.includes(choiceAnswer.choice)) {
        throw new DecisionError(
          `TypeSafe returned unknown choice "${choiceAnswer.choice}" for question "${id}"`,
        );
      }

      for (const [option, probability] of Object.entries(choiceAnswer.probabilities)) {
        if (!options.includes(option)) {
          throw new DecisionError(
            `TypeSafe returned a probability for unknown choice "${option}" in question "${id}"`,
          );
        }

        if (typeof probability !== "number") {
          throw new DecisionError(
            `TypeSafe returned a non-numeric probability for "${option}" in question "${id}"`,
          );
        }
      }

      for (const option of options) {
        if (typeof choiceAnswer.probabilities[option] !== "number") {
          throw new DecisionError(
            `TypeSafe response is missing the probability for "${option}" in question "${id}"`,
          );
        }
      }

      return;
    }

    case "score": {
      const scoreAnswer = answer as Extract<ParsedAnswer, { type: "score" }>;
      const levels = question.criteria.map((_, index) => String(index));

      if (scoreAnswer.score < 0 || scoreAnswer.score > levels.length - 1) {
        throw new DecisionError(
          `TypeSafe returned score ${scoreAnswer.score} outside the ${levels.length} levels of question "${id}"`,
        );
      }

      for (const [level, probability] of Object.entries(scoreAnswer.probabilities)) {
        if (!levels.includes(level)) {
          throw new DecisionError(
            `TypeSafe returned a probability for unknown level "${level}" in question "${id}"`,
          );
        }

        if (typeof probability !== "number") {
          throw new DecisionError(
            `TypeSafe returned a non-numeric probability for level "${level}" in question "${id}"`,
          );
        }
      }

      for (const level of levels) {
        if (typeof scoreAnswer.probabilities[level] !== "number") {
          throw new DecisionError(
            `TypeSafe response is missing the probability for level "${level}" in question "${id}"`,
          );
        }

        if (typeof scoreAnswer.legend[level] !== "string") {
          throw new DecisionError(
            `TypeSafe response is missing the legend for level "${level}" in question "${id}"`,
          );
        }
      }

      return;
    }
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 529 || status >= 500;
}

function retryDelayMs(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
  }

  const date = Date.parse(header);

  if (Number.isFinite(date)) {
    return Math.min(Math.max(date - Date.now(), 0), MAX_RETRY_DELAY_MS);
  }

  return undefined;
}

function isAbortLike(error: unknown): boolean {
  return (
    error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

function abortError(
  timeoutSignal: AbortSignal,
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): DecisionError {
  if (callerSignal?.aborted) {
    return new DecisionError("TypeSafe request was aborted by the caller");
  }

  if (timeoutSignal.aborted) {
    return new DecisionError(`TypeSafe request timed out after ${timeoutMs}ms`);
  }

  return new DecisionError("TypeSafe request was aborted");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("aborted"));
    };

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

class JevDecider implements DecisionClient {
  readonly provider = "jev" as const;

  constructor(private readonly options: JevDeciderOptions) {}

  async decide<Q extends Record<string, DecisionQuestion>>(
    state: unknown,
    questions: Q,
    opts?: DecideOptions,
  ): Promise<DecisionAnswers<Q>> {
    const apiKey = this.options.apiKey ?? process.env.TYPESAFE_API_KEY;

    if (!apiKey) {
      throw new DecisionError("TYPESAFE_API_KEY is not set");
    }

    for (const [id, question] of Object.entries(questions)) {
      validateQuestion(id, question);
    }

    const timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    // The query bounds every attempt, including any retry backoff.
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = opts?.signal
      ? AbortSignal.any([timeoutSignal, opts.signal])
      : timeoutSignal;

    const body = {
      model: resolveModel(this.options.model),
      state,
      questions,
    };
    let bodyText: string;

    try {
      bodyText = JSON.stringify(body);
    } catch (error) {
      throw new DecisionError(
        `Decision request could not be serialised: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    const headers: Record<string, string> = {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    };

    if (bodyText.length > LONG_CONTEXT_THRESHOLD_CHARS) {
      headers["TypeSafe-Danger-Zone-Long-Context"] = "true";
    }

    const url = `${resolveBaseUrl(this.options.baseUrl)}/v1/systemone`;

    let response: Response;

    try {
      response = await this.request(url, headers, bodyText, signal);
    } catch (error) {
      if (error instanceof DecisionError) {
        throw error;
      }

      if (isAbortLike(error)) {
        throw abortError(timeoutSignal, opts?.signal, timeoutMs);
      }

      throw new DecisionError(
        `TypeSafe request failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new DecisionError(
        `TypeSafe request failed with ${response.status} ${response.statusText}${detail ? `: ${excerpt(detail)}` : ""}`,
        { status: response.status },
      );
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch (error) {
      if (isAbortLike(error)) {
        throw abortError(timeoutSignal, opts?.signal, timeoutMs);
      }

      throw new DecisionError(
        `TypeSafe returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    const parsed = ResponseSchema.safeParse(payload);

    if (!parsed.success) {
      throw new DecisionError(
        `TypeSafe returned an invalid response: ${parsed.error.message}`,
      );
    }

    const answers: Record<string, ParsedAnswer> = {};

    for (const [id, question] of Object.entries(questions)) {
      const answer = parsed.data.answers[id];

      if (!answer) {
        throw new DecisionError(`TypeSafe response is missing an answer for "${id}"`);
      }

      validateAnswer(id, question, answer);
      answers[id] = answer;
    }

    return answers as DecisionAnswers<Q>;
  }

  private async request(
    url: string,
    headers: Record<string, string>,
    bodyText: string,
    signal: AbortSignal,
  ): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: bodyText,
        signal,
      });

      if (response.ok || attempt > 0 || !isRetryableStatus(response.status)) {
        return response;
      }

      // Free the socket before waiting; the retry sends a fresh request.
      await response.body?.cancel().catch(() => undefined);
      const delay = retryDelayMs(response.headers.get("retry-after")) ?? RETRY_BACKOFF_MS;
      await sleep(delay, signal);
    }
  }
}

export function createJevDecider(options: JevDeciderOptions = {}): DecisionClient {
  return new JevDecider(options);
}
