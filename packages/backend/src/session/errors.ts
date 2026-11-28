export type SessionErrorCode =
  | "not_found"
  | "active"
  | "ended"
  | "time_limit"
  | "no_pair"
  | "unavailable"
  | "wrong_mode"
  | "call_active"
  | "evaluated"
  | "audio_received"
  | "transcription_failed"
  | "unknown_test"
  | "insufficient_time";

/**
 * A session failure with an HTTP status attached, so routes can map it without
 * inspecting messages.
 */
export class SessionError extends Error {
  constructor(
    message: string,
    readonly code: SessionErrorCode,
    readonly status: 400 | 404 | 409 | 500 | 502 = 409,
  ) {
    super(message);
    this.name = "SessionError";
  }
}
