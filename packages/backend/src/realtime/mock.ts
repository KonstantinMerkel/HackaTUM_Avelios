import type {
  CreateCallInput,
  PatientTranscriptEvent,
  RealtimeCall,
  RealtimeClient,
  RealtimeSessionConfig,
} from "./client.js";

export interface MockCallInfo {
  callId: string;
  session: RealtimeSessionConfig;
  startedAtMs: number;
}

interface ActiveMockCall extends MockCallInfo {
  onPatientTranscript: (event: PatientTranscriptEvent) => void;
  onClosed?: () => void;
  onAbort: () => void;
  signal: AbortSignal;
}

const MOCK_SDP_ANSWER =
  "v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=mock\r\nt=0 0\r\na=mock-realtime\r\n";

let sequence = 0;
const activeCalls = new Map<string, ActiveMockCall>();
const hangups: string[] = [];
const instructionUpdates: Array<{ callId: string; instructions: string }> = [];

function removeCall(callId: string): ActiveMockCall | undefined {
  const call = activeCalls.get(callId);

  if (!call) {
    return undefined;
  }

  activeCalls.delete(callId);
  call.signal.removeEventListener("abort", call.onAbort);

  return call;
}

class MockRealtimeClient implements RealtimeClient {
  readonly provider = "mock" as const;

  async createCall(input: CreateCallInput): Promise<RealtimeCall> {
    sequence += 1;
    const callId = `rtc_mock_${sequence}`;
    const startedAtMs = Date.now();

    const call: ActiveMockCall = {
      callId,
      session: input.session,
      startedAtMs,
      onPatientTranscript: input.onPatientTranscript,
      onClosed: input.onClosed,
      signal: input.signal,
      onAbort: () => {
        if (!removeCall(callId)) {
          return;
        }

        hangups.push(callId);
        input.onClosed?.();
      },
    };

    activeCalls.set(callId, call);
    input.signal.addEventListener("abort", call.onAbort, { once: true });

    if (input.signal.aborted) {
      call.onAbort();
    }

    return { callId, sdpAnswer: MOCK_SDP_ANSWER };
  }

  async hangup(callId: string): Promise<void> {
    const call = removeCall(callId);

    if (!call) {
      return;
    }

    hangups.push(callId);
    call.onClosed?.();
  }

  async updateInstructions(callId: string, instructions: string): Promise<void> {
    const call = activeCalls.get(callId);

    if (!call) {
      return;
    }

    call.session = { ...call.session, instructions };
    instructionUpdates.push({ callId, instructions });
  }
}

export function createMockRealtimeClient(): RealtimeClient {
  return new MockRealtimeClient();
}

/**
 * Emits a patient transcript event for an active mock call. Without explicit
 * timing the segment ends now and gets a duration estimated from its length.
 */
export function emitMockPatientTranscript(
  callId: string,
  text: string,
  timing?: { startedAtMs?: number; endedAtMs?: number },
): void {
  const call = activeCalls.get(callId);

  if (!call) {
    throw new Error(`No active mock realtime call ${callId}`);
  }

  const endedAtMs = timing?.endedAtMs ?? Date.now();
  const startedAtMs =
    timing?.startedAtMs ?? endedAtMs - Math.max(500, Math.min(8000, text.length * 50));

  call.onPatientTranscript({ text, startedAtMs, endedAtMs });
}

export function getMockCalls(): MockCallInfo[] {
  return [...activeCalls.values()].map(({ callId, session, startedAtMs }) => ({
    callId,
    session,
    startedAtMs,
  }));
}

export function getMockHangups(): string[] {
  return [...hangups];
}

/** Instruction updates sent to active mock calls, oldest first. */
export function getMockInstructionUpdates(): Array<{ callId: string; instructions: string }> {
  return [...instructionUpdates];
}

/** Clears active calls, hangup records and the call counter. */
export function resetRealtimeMock(): void {
  for (const call of activeCalls.values()) {
    call.signal.removeEventListener("abort", call.onAbort);
  }

  activeCalls.clear();
  hangups.length = 0;
  instructionUpdates.length = 0;
  sequence = 0;
}
