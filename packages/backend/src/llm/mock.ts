import { TranscriptionSchema, type Transcription } from "@app/shared";
import { z } from "zod";
import type {
  LlmClient,
  LlmMessage,
  LlmOptions,
  LlmRole,
  TranscriptionInput,
} from "./client.js";

/**
 * A mock handler may return a string (normal completion) or any JSON-safe
 * value (used by `json()` and `transcribe()`). Handlers are looked up per role
 * at call time, so feature modules can register them without importing the
 * client factory. Transcriber handlers receive the audio input as the third
 * argument and must return a `Transcription`-shaped value.
 */
export type MockHandler = (
  messages: LlmMessage[],
  opts: LlmOptions,
  input?: TranscriptionInput,
) => unknown;

const handlers = new Map<LlmRole, MockHandler>();

/** Registers a role handler. Returns a function that removes it again. */
export function registerMockHandler(role: LlmRole, handler: MockHandler): () => void {
  handlers.set(role, handler);

  return () => {
    if (handlers.get(role) === handler) {
      handlers.delete(role);
    }
  };
}

export function resetMockHandlers(role?: LlmRole): void {
  if (role) {
    handlers.delete(role);
    return;
  }

  handlers.clear();
}

export function getMockHandler(role: LlmRole): MockHandler | undefined {
  return handlers.get(role);
}

const FALLBACK_TEXT: Record<LlmRole, string> = {
  runner: "I am not sure. It started a few days ago and has been getting worse.",
  evaluator: "Mock evaluation: the student asked a structured set of questions.",
  extractor: "Mock extraction: no fields were extracted.",
  transcriber: "I have had this chest pain since this morning.",
  mood: "Mock mood: the patient looks composed.",
};

const FALLBACK_TRANSCRIPTION: Transcription = {
  text: "I have had this chest pain since this morning. It gets worse when I breathe deeply.",
  segments: [
    { start: 0.4, end: 3.2, text: "I have had this chest pain since this morning." },
    { start: 3.6, end: 6.1, text: "It gets worse when I breathe deeply." },
  ],
};

/** Turns a plain handler string into a transcription with one timed segment. */
function transcriptionFromText(text: string): Transcription {
  const trimmed = text.trim();

  if (!trimmed) {
    return { text, segments: [] };
  }

  const wordCount = trimmed.split(/\s+/).length;

  return {
    text,
    segments: [{ start: 0, end: Math.max(1, wordCount * 0.4), text: trimmed }],
  };
}

async function invoke(
  role: LlmRole,
  messages: LlmMessage[],
  opts: LlmOptions,
): Promise<unknown> {
  const handler = handlers.get(role);

  if (handler) {
    return handler(messages, opts);
  }

  return FALLBACK_TEXT[role];
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

const TOKEN_PATTERN = /\S+\s*/g;

function* tokenize(text: string): Generator<string> {
  const tokens = text.match(TOKEN_PATTERN);

  if (!tokens || tokens.length === 0) {
    yield text;
    return;
  }

  yield* tokens;
}

type JsonSchema = Record<string, unknown>;

function asRecord(value: unknown): JsonSchema | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonSchema)
    : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Builds a deterministic, schema-shaped value from JSON Schema. This lets the
 * generic mock satisfy `json()` calls without a registered handler, which is
 * useful for smoke tests and UI work before the evaluator exists.
 */
function sampleJsonSchema(schema: unknown, root?: JsonSchema, depth = 0): unknown {
  if (depth > 24) {
    return null;
  }

  const node = asRecord(schema);

  if (!node) {
    return null;
  }

  const document = root ?? node;

  if (typeof node.$ref === "string") {
    if (node.$ref.startsWith("#/$defs/")) {
      const defs = asRecord(document.$defs);
      const name = decodeURIComponent(node.$ref.slice("#/$defs/".length));
      const target = defs?.[name];

      if (target !== undefined) {
        return sampleJsonSchema(target, document, depth + 1);
      }
    }

    return null;
  }

  if ("default" in node) {
    return node.default;
  }

  if ("const" in node) {
    return node.const;
  }

  if (Array.isArray(node.enum)) {
    return node.enum[0] ?? null;
  }

  for (const keyword of ["anyOf", "oneOf"] as const) {
    const options = node[keyword];

    if (Array.isArray(options)) {
      for (const option of options) {
        const sample = sampleJsonSchema(option, document, depth + 1);

        if (sample !== undefined) {
          return sample;
        }
      }
    }
  }

  if (Array.isArray(node.allOf)) {
    const merged: Record<string, unknown> = {};

    for (const branch of node.allOf) {
      const sample = asRecord(sampleJsonSchema(branch, document, depth + 1));

      if (sample) {
        Object.assign(merged, sample);
      }
    }

    return merged;
  }

  let type = node.type;

  if (Array.isArray(type)) {
    type = type.find((candidate) => candidate !== "null") ?? "null";
  }

  if (type === "object" || node.properties !== undefined) {
    const properties = asRecord(node.properties) ?? {};
    const propertyNames = asRecord(node.propertyNames);
    const additional = node.additionalProperties;

    if (
      propertyNames &&
      Array.isArray(propertyNames.enum) &&
      additional !== undefined &&
      additional !== false
    ) {
      const record: Record<string, unknown> = {};

      for (const key of propertyNames.enum) {
        if (typeof key === "string") {
          record[key] = sampleJsonSchema(additional, document, depth + 1);
        }
      }

      return record;
    }

    const required = Array.isArray(node.required)
      ? node.required.filter((key): key is string => typeof key === "string")
      : [];
    const result: Record<string, unknown> = {};

    for (const key of required) {
      result[key] = sampleJsonSchema(properties[key], document, depth + 1);
    }

    for (const [key, property] of Object.entries(properties)) {
      if (!(key in result)) {
        result[key] = sampleJsonSchema(property, document, depth + 1);
      }
    }

    return result;
  }

  if (type === "array") {
    const minItems = Math.min(asNumber(node.minItems) ?? 0, 50);
    const result: unknown[] = [];

    for (let index = 0; index < minItems; index += 1) {
      result.push(sampleJsonSchema(node.items, document, depth + 1));
    }

    return result;
  }

  if (type === "string") {
    const minLength = asNumber(node.minLength) ?? 0;
    const format = typeof node.format === "string" ? node.format : undefined;

    if (format === "date") {
      return "2026-01-01";
    }

    if (format === "date-time") {
      return "2026-01-01T00:00:00.000Z";
    }

    if (format === "email") {
      return "mock@example.com";
    }

    if (format === "uuid") {
      return "00000000-0000-4000-8000-000000000000";
    }

    if (format === "uri" || format === "url") {
      return "https://example.com";
    }

    return minLength > 0 ? "x".repeat(minLength) : "";
  }

  if (type === "integer" || type === "number") {
    const exclusiveMinimum = asNumber(node.exclusiveMinimum);

    if (exclusiveMinimum !== undefined) {
      return type === "integer" ? Math.ceil(exclusiveMinimum) + 1 : exclusiveMinimum + 0.5;
    }

    const minimum = asNumber(node.minimum);

    if (minimum !== undefined) {
      return type === "integer" ? Math.ceil(minimum) : minimum;
    }

    return 0;
  }

  if (type === "boolean") {
    return false;
  }

  if (type === "null") {
    return null;
  }

  return null;
}

class MockLlmClient implements LlmClient {
  async chat(messages: LlmMessage[], opts: LlmOptions): Promise<string> {
    return asText(await invoke(opts.role, messages, opts));
  }

  async *stream(messages: LlmMessage[], opts: LlmOptions): AsyncIterable<string> {
    const text = await this.chat(messages, opts);

    for (const token of tokenize(text)) {
      yield token;
    }
  }

  async json<T>(
    messages: LlmMessage[],
    schema: z.ZodType<T>,
    opts: LlmOptions,
  ): Promise<T> {
    const handler = handlers.get(opts.role);

    if (handler) {
      const output = await handler(messages, opts);
      const value = typeof output === "string" ? JSON.parse(output) : output;
      return schema.parse(value);
    }

    try {
      const jsonSchema = z.toJSONSchema(schema, {
        io: "output",
        unrepresentable: "any",
      });
      return schema.parse(sampleJsonSchema(jsonSchema));
    } catch (error) {
      throw new Error(
        `The mock LLM could not synthesise a value for the ${opts.role} schema. Register a handler with registerMockHandler("${opts.role}", fn).`,
        { cause: error },
      );
    }
  }

  async transcribe(input: TranscriptionInput): Promise<Transcription> {
    const handler = handlers.get("transcriber");
    const output = handler
      ? await handler([], { role: "transcriber" }, input)
      : FALLBACK_TRANSCRIPTION;

    return TranscriptionSchema.parse(
      typeof output === "string" ? transcriptionFromText(output) : output,
    );
  }
}

export function createMockClient(): LlmClient {
  return new MockLlmClient();
}
