import type { LlmClient } from "./client.js";
import { createGroqClient } from "./groq.js";
import { createMockClient } from "./mock.js";

let cached: LlmClient | undefined;

/**
 * Returns the process-wide LLM client. The deterministic mock is used when
 * LLM_MOCK=1 or when no GROQ_API_KEY is configured, otherwise Groq.
 */
export function getLlm(): LlmClient {
  if (cached) {
    return cached;
  }

  cached =
    process.env.LLM_MOCK === "1" || !process.env.GROQ_API_KEY
      ? createMockClient()
      : createGroqClient();

  return cached;
}

/** Drops the cached client. Intended for tests that change the environment. */
export function resetLlm(): void {
  cached = undefined;
}

export * from "./client.js";
export { createGroqClient, modelForRole } from "./groq.js";
export {
  createMockClient,
  getMockHandler,
  registerMockHandler,
  resetMockHandlers,
  type MockHandler,
} from "./mock.js";
