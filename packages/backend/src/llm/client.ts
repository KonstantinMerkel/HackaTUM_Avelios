import type { Transcription } from "@app/shared";
import type { z } from "zod";

export const LLM_ROLES = ["runner", "evaluator", "extractor", "transcriber", "mood"] as const;
export type LlmRole = (typeof LLM_ROLES)[number];

export type LlmMessageRole = "system" | "user" | "assistant";

export interface LlmMessage {
  role: LlmMessageRole;
  content: string;
}

export interface LlmOptions {
  role: LlmRole;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface TranscriptionInput {
  audio: Uint8Array | Blob;
  filename: string;
  mimeType: string;
  /** ISO-639-1 language code. Defaults to en. */
  language?: string;
}

/**
 * The single seam between feature modules and an inference provider. Feature
 * modules depend on this interface, never on Groq directly, so tests and
 * offline development can run against the deterministic mock.
 */
export interface LlmClient {
  /** Non-streaming completion. */
  chat(messages: LlmMessage[], opts: LlmOptions): Promise<string>;

  /** Streams text deltas as they arrive. */
  stream(messages: LlmMessage[], opts: LlmOptions): AsyncIterable<string>;

  /**
   * Completion constrained to JSON, parsed and validated with `schema`.
   * Throws when the model output is not valid JSON or does not match.
   */
  json<T>(messages: LlmMessage[], schema: z.ZodType<T>, opts: LlmOptions): Promise<T>;

  /**
   * Speech to text over a whole audio recording. Segments are returned in
   * seconds from the start of the audio, so voice mode can place them on the
   * session timeline.
   */
  transcribe(input: TranscriptionInput): Promise<Transcription>;
}
