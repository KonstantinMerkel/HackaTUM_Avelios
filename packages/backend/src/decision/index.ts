import type { DecisionClient } from "./client.js";
import { createJevDecider } from "./jev.js";
import { createMockDecider } from "./mock.js";

// `undefined` means "not resolved yet"; `null` means "no provider configured".
let cached: DecisionClient | null | undefined;

/**
 * Returns the process-wide decision client. The deterministic mock is used when
 * DECISION_MOCK=1, Jev when TYPESAFE_API_KEY is set, and null otherwise so the
 * caller can fall back to the text LLM.
 */
export function getDecider(): DecisionClient | null {
  if (cached !== undefined) {
    return cached;
  }

  cached =
    process.env.DECISION_MOCK === "1"
      ? createMockDecider()
      : process.env.TYPESAFE_API_KEY
        ? createJevDecider()
        : null;

  return cached;
}

/** Drops the cached client. Intended for tests that change the environment. */
export function resetDecider(): void {
  cached = undefined;
}

export * from "./client.js";
export { createJevDecider, DecisionError, type JevDeciderOptions } from "./jev.js";
export {
  createMockDecider,
  registerDecisionMockHandler,
  resetDecisionMockHandlers,
  type DecisionMockAnswer,
  type DecisionMockHandler,
} from "./mock.js";
