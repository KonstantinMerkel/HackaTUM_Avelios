import WebSocket from "ws";
import { z } from "zod";
import type {
  CreateCallInput,
  RealtimeCall,
  RealtimeClient,
  RealtimeSessionConfig,
} from "./client.js";
import { openAiVoiceFor } from "./voices.js";

const DEFAULT_BASE_URL = "https://api.openai.com";
const DEFAULT_MODEL = "gpt-realtime-2.1";

export class RealtimeError extends Error {
  readonly status: number | undefined;

  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "RealtimeError";
    this.status = options?.status;
  }
}

/**
 * The subset of a WebSocket used for the sideband. Injecting it keeps the
 * client testable without opening a real socket.
 */
export interface SidebandSocket {
  on(event: "open", listener: () => void): void;
  on(event: "message", listener: (data: unknown) => void): void;
  on(event: "error", listener: (error: unknown) => void): void;
  on(event: "close", listener: () => void): void;
  /** Sends a client event; optional so read-only test doubles stay small. */
  send?(data: string): void;
  close(): void;
}

export type SidebandSocketFactory = (
  url: string,
  headers: Record<string, string>,
) => SidebandSocket;

export interface OpenAiRealtimeOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  fetch?: typeof fetch;
  createSocket?: SidebandSocketFactory;
  now?: () => number;
}

function defaultSocketFactory(
  url: string,
  headers: Record<string, string>,
): SidebandSocket {
  return new WebSocket(url, { headers }) as unknown as SidebandSocket;
}

/**
 * The session as POSTed to /v1/realtime/calls. Leave `max_output_tokens` at
 * its `inf` default: the text runner's maxTokens does not apply to voice.
 * Voice mode is push-to-talk, so server turn detection is off: the browser
 * commits the input buffer and asks for a response when the talk key is
 * released, and cancels a running response when it is pressed (barge-in).
 * `near_field` noise reduction stays on.
 */
export function buildSessionConfig(
  session: RealtimeSessionConfig,
  model: string,
): Record<string, unknown> {
  return {
    type: "realtime",
    model: session.model ?? model,
    instructions: session.instructions,
    audio: {
      input: {
        noise_reduction: { type: "near_field" },
        turn_detection: null,
      },
      output: {
        voice: openAiVoiceFor(session.voice),
      },
    },
  };
}

/** Reads `rtc_...` from `Location: /v1/realtime/calls/rtc_...`. */
export function callIdFromLocation(location: string | null): string | undefined {
  if (!location) {
    return undefined;
  }

  const path = location.split(/[?#]/)[0] ?? "";
  const segment = path.split("/").filter(Boolean).pop();

  return segment || undefined;
}

const SidebandEventSchema = z.object({
  type: z.string(),
  response_id: z.string().optional(),
  item_id: z.string().optional(),
  response: z
    .object({
      id: z.string().optional(),
      status: z.string().optional(),
      status_details: z
        .object({ reason: z.string().optional(), type: z.string().optional() })
        .nullish(),
    })
    .optional(),
  transcript: z.string().optional(),
  // Legacy alias used by some Realtime events.
  text: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

type SidebandEvent = z.infer<typeof SidebandEventSchema>;

function decodeMessage(data: unknown): string | undefined {
  if (typeof data === "string") {
    return data;
  }

  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(data);
  }

  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data);
  }

  return undefined;
}

function parseSidebandEvent(data: unknown): SidebandEvent | undefined {
  const text = decodeMessage(data);

  if (!text) {
    return undefined;
  }

  try {
    return SidebandEventSchema.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

class OpenAiRealtimeClient implements RealtimeClient {
  readonly provider = "openai" as const;

  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly createSocket: SidebandSocketFactory;
  private readonly now: () => number;
  private readonly sockets = new Map<string, SidebandSocket>();

  constructor(options: OpenAiRealtimeOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.model = options.model ?? process.env.OPENAI_REALTIME_MODEL ?? DEFAULT_MODEL;
    this.fetchImpl = options.fetch ?? fetch;
    this.createSocket = options.createSocket ?? defaultSocketFactory;
    this.now = options.now ?? Date.now;
  }

  async createCall(input: CreateCallInput): Promise<RealtimeCall> {
    if (!this.apiKey) {
      throw new RealtimeError("OPENAI_API_KEY is not set");
    }

    const form = new FormData();
    form.set("sdp", input.sdp);
    form.set("session", JSON.stringify(buildSessionConfig(input.session, this.model)));

    const response = await this.fetchImpl(`${this.baseUrl}/v1/realtime/calls`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
      },
      body: form,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new RealtimeError(
        `OpenAI realtime call creation failed with ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`,
        { status: response.status },
      );
    }

    const sdpAnswer = await response.text();
    const callId = callIdFromLocation(response.headers.get("location"));

    if (!callId) {
      throw new RealtimeError("OpenAI realtime call creation returned no Location header");
    }

    this.attachSideband(callId, input);

    return { callId, sdpAnswer };
  }

  async hangup(callId: string): Promise<void> {
    try {
      if (!this.apiKey) {
        throw new RealtimeError("OPENAI_API_KEY is not set");
      }

      const response = await this.fetchImpl(
        `${this.baseUrl}/v1/realtime/calls/${encodeURIComponent(callId)}/hangup`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${this.apiKey}`,
          },
        },
      );

      if (!response.ok && response.status !== 404) {
        const detail = await response.text().catch(() => "");
        throw new RealtimeError(
          `OpenAI realtime hangup failed with ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`,
          { status: response.status },
        );
      }
    } finally {
      this.closeSideband(callId);
    }
  }

  async updateInstructions(callId: string, instructions: string): Promise<void> {
    const socket = this.sockets.get(callId);

    if (!socket?.send) {
      return;
    }

    socket.send(
      JSON.stringify({
        type: "session.update",
        session: { type: "realtime", instructions },
      }),
    );
  }

  private sidebandUrl(callId: string): string {
    const url = new URL(this.baseUrl);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    url.pathname = "/v1/realtime";
    url.search = new URLSearchParams({ call_id: callId }).toString();

    return url.toString();
  }

  private attachSideband(callId: string, input: CreateCallInput): void {
    const responseStarts = new Map<string, number>();
    let responseActive = false;
    let lastSpeechStoppedAt: number | undefined;
    let closed = false;

    const finish = () => {
      if (closed) {
        return;
      }

      closed = true;
      input.signal.removeEventListener("abort", onAbort);
      this.closeSideband(callId);
      input.onClosed?.();
    };

    const onAbort = () => {
      void this.hangup(callId).catch((error: unknown) => {
        console.error("[realtime] hangup after abort failed", error);
      });
      finish();
    };

    let socket: SidebandSocket;

    try {
      socket = this.createSocket(this.sidebandUrl(callId), {
        authorization: `Bearer ${this.apiKey ?? ""}`,
      });
    } catch (error) {
      console.error("[realtime] sideband connection failed", error);
      input.onClosed?.();
      return;
    }

    this.sockets.set(callId, socket);

    socket.on("message", (data) => {
      const event = parseSidebandEvent(data);

      if (!event) {
        return;
      }

      if (event.type === "input_audio_buffer.speech_started") {
        console.info(`[realtime] student speech started on call ${callId}`, {
          responseActive,
        });

        if (responseActive) {
          console.warn(
            `[realtime] student barge-in on call ${callId} while a patient response is active`,
          );
        }

        return;
      }

      if (event.type === "input_audio_buffer.speech_stopped") {
        lastSpeechStoppedAt = this.now();
        console.info(`[realtime] student speech stopped on call ${callId}`, {
          itemId: event.item_id,
          responseActive,
        });

        return;
      }

      if (event.type === "input_audio_buffer.committed") {
        console.info(`[realtime] student turn committed on call ${callId}`, {
          itemId: event.item_id,
          sinceSpeechStoppedMs:
            lastSpeechStoppedAt === undefined ? undefined : this.now() - lastSpeechStoppedAt,
          responseActive,
        });

        return;
      }

      if (event.type === "response.created") {
        responseActive = true;
        const responseId = event.response?.id;
        const now = this.now();

        if (responseId) {
          responseStarts.set(responseId, now);
        }

        console.info(`[realtime] response.created on call ${callId}`, {
          responseId,
          turnGapMs: lastSpeechStoppedAt === undefined ? undefined : now - lastSpeechStoppedAt,
        });

        return;
      }

      if (event.type === "response.done") {
        responseActive = false;
        console.info(`[realtime] response.done on call ${callId}`, {
          responseId: event.response?.id ?? event.response_id,
          status: event.response?.status,
          reason: event.response?.status_details?.reason,
        });

        return;
      }

      if (event.type === "output_audio_buffer.cleared") {
        console.info(`[realtime] output audio buffer cleared on call ${callId}`);
        return;
      }

      if (event.type === "error") {
        console.warn(`[realtime] error on call ${callId}: ${event.error?.message ?? "unknown"}`);
        return;
      }

      if (
        event.type !== "response.output_audio_transcript.done" &&
        event.type !== "response.audio_transcript.done"
      ) {
        return;
      }

      const text = event.transcript ?? event.text;

      if (!text) {
        return;
      }

      // Generation end, which can precede the end of playback by the buffered
      // audio. output_audio_buffer.stopped is delivered to the WebRTC client,
      // not reliably to this sideband, so it is not used for timing.
      const endedAtMs = this.now();
      const startedAtMs =
        (event.response_id ? responseStarts.get(event.response_id) : undefined) ??
        endedAtMs;

      if (event.response_id) {
        responseStarts.delete(event.response_id);
      }

      input.onPatientTranscript({ text, startedAtMs, endedAtMs });
    });

    socket.on("error", (error) => {
      console.error("[realtime] sideband error", error);
    });

    socket.on("close", () => {
      finish();
    });

    if (input.signal.aborted) {
      onAbort();
      return;
    }

    input.signal.addEventListener("abort", onAbort, { once: true });
  }

  private closeSideband(callId: string): void {
    const socket = this.sockets.get(callId);

    if (!socket) {
      return;
    }

    this.sockets.delete(callId);

    try {
      socket.close();
    } catch {
      // Closing an already closed socket is not an error for us.
    }
  }
}

export function createOpenAiRealtimeClient(
  options: OpenAiRealtimeOptions = {},
): RealtimeClient {
  return new OpenAiRealtimeClient(options);
}
