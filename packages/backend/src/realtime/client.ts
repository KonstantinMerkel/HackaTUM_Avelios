/**
 * What the voice patient should be. The realtime provider maps our voice id
 * (from `voiceFor`) to one of its own voices.
 */
export interface RealtimeSessionConfig {
  /** Realtime model id. Defaults to OPENAI_REALTIME_MODEL. */
  model?: string;
  instructions: string;
  voice: string;
}

/** A patient turn heard on the sideband. Timestamps are epoch milliseconds. */
export interface PatientTranscriptEvent {
  text: string;
  startedAtMs: number;
  endedAtMs: number;
}

export interface CreateCallInput {
  /** The browser's SDP offer. */
  sdp: string;
  session: RealtimeSessionConfig;
  /** Aborting hangs up the call and closes the sideband. */
  signal: AbortSignal;
  onPatientTranscript: (event: PatientTranscriptEvent) => void;
  /** Called once when the sideband closes or the call is hung up. */
  onClosed?: () => void;
}

export interface RealtimeCall {
  callId: string;
  sdpAnswer: string;
}

/**
 * The single seam between the session module and the voice provider. Feature
 * modules depend on this interface, never on OpenAI directly.
 */
export interface RealtimeClient {
  readonly provider: "openai" | "mock";
  createCall(input: CreateCallInput): Promise<RealtimeCall>;
  /** Ends an active call. Unknown call ids are ignored. */
  hangup(callId: string): Promise<void>;
  /**
   * Replaces the patient's instructions on an active call, for example after
   * the student ordered a test. Unknown call ids are ignored.
   */
  updateInstructions(callId: string, instructions: string): Promise<void>;
}
