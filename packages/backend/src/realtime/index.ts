import type { RealtimeClient } from "./client.js";
import { createMockRealtimeClient } from "./mock.js";
import { createOpenAiRealtimeClient } from "./openai.js";

let cached: RealtimeClient | undefined;

/**
 * Returns the process-wide realtime client. The deterministic mock is used
 * when REALTIME_MOCK=1 or when no OPENAI_API_KEY is configured, otherwise
 * OpenAI.
 */
export function getRealtime(): RealtimeClient {
  if (cached) {
    return cached;
  }

  cached =
    process.env.OPENAI_API_KEY && process.env.REALTIME_MOCK !== "1"
      ? createOpenAiRealtimeClient()
      : createMockRealtimeClient();

  return cached;
}

/** Drops the cached client. Intended for tests that change the environment. */
export function resetRealtime(): void {
  cached = undefined;
}

/** Hangs up through the active client, ignoring unknown call ids. */
export async function hangupCall(callId: string): Promise<void> {
  await getRealtime().hangup(callId);
}

export * from "./client.js";
export { buildSessionConfig, callIdFromLocation, RealtimeError } from "./openai.js";
export { createOpenAiRealtimeClient, type OpenAiRealtimeOptions } from "./openai.js";
export {
  createMockRealtimeClient,
  emitMockPatientTranscript,
  getMockCalls,
  getMockHangups,
  getMockInstructionUpdates,
  resetRealtimeMock,
  type MockCallInfo,
} from "./mock.js";
export { openAiVoiceFor } from "./voices.js";
