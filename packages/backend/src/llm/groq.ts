import { TranscriptionSchema, type Transcription } from "@app/shared";
import { z } from "zod";
import type {
  LlmClient,
  LlmMessage,
  LlmOptions,
  LlmRole,
  TranscriptionInput,
} from "./client.js";

const DEFAULT_MODELS: Record<LlmRole, string> = {
  runner: "openai/gpt-oss-120b",
  evaluator: "openai/gpt-oss-120b",
  extractor: "openai/gpt-oss-20b",
  transcriber: "whisper-large-v3-turbo",
  mood: "openai/gpt-oss-20b",
};

const MODEL_ENV_VARS: Record<LlmRole, string> = {
  runner: "GROQ_MODEL_RUNNER",
  evaluator: "GROQ_MODEL_EVALUATOR",
  extractor: "GROQ_MODEL_EXTRACTOR",
  transcriber: "GROQ_MODEL_TRANSCRIBER",
  // The mood question is an evaluation-class call, so it shares the model.
  mood: "GROQ_MODEL_EVALUATOR",
};

const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";

function baseUrl(): string {
  return process.env.GROQ_BASE_URL ?? DEFAULT_BASE_URL;
}

export function modelForRole(role: LlmRole): string {
  return process.env[MODEL_ENV_VARS[role]] ?? DEFAULT_MODELS[role];
}

interface CompletionRequest {
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  response_format?: { type: "json_object" };
  /** Groq reasoning budget; kept low for evaluator JSON so the answer fits. */
  reasoning_effort?: "low" | "medium" | "high";
  include_reasoning?: boolean;
}

const CompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable(),
        }),
      }),
    )
    .min(1),
});

const ChunkSchema = z.object({
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullable().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

async function post(body: CompletionRequest, signal?: AbortSignal): Promise<Response> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set");
  }

  const response = await fetch(`${baseUrl()}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Groq request failed with ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`,
    );
  }

  return response;
}

async function complete(
  messages: LlmMessage[],
  opts: LlmOptions,
  json: boolean,
): Promise<string> {
  const model = modelForRole(opts.role);
  // gpt-oss reasons before it answers. For evaluator and mood JSON a medium
  // budget can consume the completion and leave no JSON behind, so ask for a
  // short reasoning pass and keep the reasoning out of the response content.
  const reasoning = reasoningFor(opts.role, model);

  const response = await post(
    {
      model,
      messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
      response_format: json ? { type: "json_object" } : undefined,
      ...reasoning,
    },
    opts.signal,
  );

  const parsed = CompletionSchema.parse(await response.json());
  const content = parsed.choices[0]?.message.content;

  if (content == null) {
    throw new Error("Groq returned an empty completion");
  }

  return content;
}

/** Removes a Markdown fence that some models add around JSON output. */
function stripCodeFence(value: string): string {
  const trimmed = value.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match?.[1] ?? trimmed;
}

/**
 * The verbose_json transcription response. Groq adds segment metadata such as
 * avg_logprob and no_speech_prob; the schema keeps only what the app uses.
 */
const TranscriptionResponseSchema = z.object({
  text: z.string(),
  duration: z.number().nonnegative().optional(),
  segments: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        text: z.string(),
      }),
    )
    .optional(),
});

/** Strips MIME parameters such as `;codecs=opus` from the upload type. */
function baseMimeType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim() || "application/octet-stream";
}

/** Appends an extension when a client sends a bare filename. */
function filenameWithExtension(filename: string, mimeType: string): string {
  if (/\.[a-z0-9]+$/i.test(filename)) {
    return filename;
  }

  const extension =
    mimeType === "audio/ogg"
      ? "ogg"
      : mimeType === "audio/mp4"
        ? "m4a"
        : mimeType === "audio/wav"
          ? "wav"
          : "webm";

  return `${filename}.${extension}`;
}

async function transcribeAudio(input: TranscriptionInput): Promise<Transcription> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set");
  }

  const mimeType = baseMimeType(input.mimeType);
  const audio =
    input.audio instanceof Blob
      ? new Blob([input.audio], { type: mimeType })
      : new Blob([Uint8Array.from(input.audio).buffer], { type: mimeType });
  const form = new FormData();
  form.set("file", audio, filenameWithExtension(input.filename, mimeType));
  form.set("model", modelForRole("transcriber"));
  form.set("response_format", "verbose_json");
  form.set("language", input.language ?? "en");
  form.append("timestamp_granularities[]", "segment");

  const response = await fetch(`${baseUrl()}/audio/transcriptions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Groq transcription failed with ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`,
    );
  }

  const parsed = TranscriptionResponseSchema.parse(await response.json());
  const segments = (parsed.segments ?? []).map((segment) => ({
    start: segment.start,
    end: segment.end,
    text: segment.text.trim(),
  }));
  const text = parsed.text.trim();
  const withFallback =
    segments.length === 0 && text.length > 0
      ? [{ start: 0, end: parsed.duration ?? 0, text }]
      : segments;

  return TranscriptionSchema.parse({
    text: parsed.text,
    segments: withFallback,
  });
}

/** Returns undefined for non-payload lines, null for the [DONE] sentinel. */
function parseSseLine(line: string): string | null | undefined {
  if (!line.startsWith("data:")) {
    return undefined;
  }

  const data = line.slice("data:".length).trim();

  if (!data || data === "[DONE]") {
    return null;
  }

  const chunk = ChunkSchema.parse(JSON.parse(data));
  const token = chunk.choices?.[0]?.delta?.content;
  return token ?? undefined;
}

/**
 * gpt-oss reasons before it answers, and the reasoning shares max_tokens with
 * the reply. Evaluator and mood JSON and patient replies all need a short
 * reasoning pass: otherwise the JSON or the reply can be cut off or come back
 * empty, and a patient reply is slow.
 */
function reasoningFor(role: LlmOptions["role"], model: string) {
  return (role === "evaluator" || role === "runner" || role === "mood") &&
    model.includes("gpt-oss")
    ? { reasoning_effort: "low" as const, include_reasoning: false }
    : {};
}

class GroqClient implements LlmClient {
  async chat(messages: LlmMessage[], opts: LlmOptions): Promise<string> {
    return complete(messages, opts, false);
  }

  async *stream(messages: LlmMessage[], opts: LlmOptions): AsyncIterable<string> {
    const model = modelForRole(opts.role);
    const response = await post(
      {
        model,
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        stream: true,
        ...reasoningFor(opts.role, model),
      },
      opts.signal,
    );

    if (!response.body) {
      throw new Error("Groq returned no response body for a streaming request");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      for (;;) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });

        let newline = buffer.indexOf("\n");

        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, "");
          buffer = buffer.slice(newline + 1);
          const parsed = parseSseLine(line);

          if (parsed === null) {
            return;
          }

          if (parsed !== undefined) {
            yield parsed;
          }

          newline = buffer.indexOf("\n");
        }
      }

      const tail = buffer.trim();

      if (tail) {
        const parsed = parseSseLine(tail);

        if (typeof parsed === "string") {
          yield parsed;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async json<T>(
    messages: LlmMessage[],
    schema: z.ZodType<T>,
    opts: LlmOptions,
  ): Promise<T> {
    const content = await complete(messages, opts, true);
    let parsed: unknown;

    try {
      parsed = JSON.parse(stripCodeFence(content));
    } catch (error) {
      throw new Error(
        `Groq returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return schema.parse(parsed);
  }

  async transcribe(input: TranscriptionInput): Promise<Transcription> {
    return transcribeAudio(input);
  }
}

export function createGroqClient(): LlmClient {
  return new GroqClient();
}
