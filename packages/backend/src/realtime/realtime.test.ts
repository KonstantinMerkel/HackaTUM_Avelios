import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createOpenAiRealtimeClient,
  emitMockPatientTranscript,
  getMockCalls,
  getMockHangups,
  getRealtime,
  hangupCall,
  openAiVoiceFor,
  RealtimeError,
  resetRealtime,
  resetRealtimeMock,
  type PatientTranscriptEvent,
  type SidebandSocket,
} from "./index.js";

const ENV_KEYS = ["OPENAI_API_KEY", "OPENAI_REALTIME_MODEL", "REALTIME_MOCK"] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  resetRealtime();
  resetRealtimeMock();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  resetRealtime();
  resetRealtimeMock();
});

type Listener = (arg?: unknown) => void;

class FakeSocket {
  readonly listeners = new Map<string, Listener[]>();
  readonly sent: string[] = [];
  closed = false;

  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
  ) {}

  on(event: string, listener: Listener): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  emit(event: string, arg?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(arg);
    }
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;
    this.emit("close");
  }

  asSocket(): SidebandSocket {
    return this as unknown as SidebandSocket;
  }
}

function sdpResponse(location: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: new Headers({ location }),
    text: async () => "v=0\r\nanswer",
  } as unknown as Response;
}

function emptyResponse(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 404 ? "Not Found" : "Error",
    headers: new Headers(),
    text: async () => "",
  } as unknown as Response;
}

interface Harness {
  fetchMock: ReturnType<typeof vi.fn>;
  sockets: FakeSocket[];
  client: ReturnType<typeof createOpenAiRealtimeClient>;
  clock: { value: number };
}

function harness(location = "/v1/realtime/calls/rtc_abc"): Harness {
  const sockets: FakeSocket[] = [];
  const clock = { value: 1_000 };
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => sdpResponse(location));

  const client = createOpenAiRealtimeClient({
    apiKey: "sk-test",
    fetch: fetchMock as unknown as typeof fetch,
    now: () => clock.value,
    createSocket: (url, headers) => {
      const socket = new FakeSocket(url, headers);
      sockets.push(socket);
      return socket.asSocket();
    },
  });

  return { fetchMock, sockets, client, clock };
}

const sessionConfig = {
  instructions: "You are a patient with chest pain.",
  voice: "female-young",
};

describe("openAiVoiceFor", () => {
  it("maps our voice ids to OpenAI voices", () => {
    expect(openAiVoiceFor("female-young")).toBe("marin");
    expect(openAiVoiceFor("male-older")).toBe("cedar");
    expect(openAiVoiceFor("neutral-middle")).toBe("sage");
    expect(openAiVoiceFor("unknown")).toBe("marin");
  });
});

describe("OpenAI realtime client", () => {
  it("replaces the instructions over the sideband and ignores unknown calls", async () => {
    const { sockets, client } = harness();

    const call = await client.createCall({
      sdp: "v=0\r\noffer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: () => {},
    });

    await client.updateInstructions(call.callId, "New instructions with test results.");
    await client.updateInstructions("rtc_unknown", "ignored");

    expect(sockets[0]?.sent.map((data) => JSON.parse(data))).toEqual([
      {
        type: "session.update",
        session: { type: "realtime", instructions: "New instructions with test results." },
      },
    ]);
  });

  it("creates a call, posts the multipart session and opens the sideband", async () => {
    const { fetchMock, sockets, client } = harness();

    const call = await client.createCall({
      sdp: "v=0\r\noffer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: () => {},
    });

    expect(client.provider).toBe("openai");
    expect(call).toEqual({ callId: "rtc_abc", sdpAnswer: "v=0\r\nanswer" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe("https://api.openai.com/v1/realtime/calls");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ authorization: "Bearer sk-test" });

    const form = init.body as FormData;
    expect(form.get("sdp")).toBe("v=0\r\noffer");
    expect(JSON.parse(String(form.get("session")))).toEqual({
      type: "realtime",
      model: "gpt-realtime-2.1",
      instructions: sessionConfig.instructions,
      audio: {
        input: {
          noise_reduction: { type: "near_field" },
          // Push-to-talk: the browser commits turns itself.
          turn_detection: null,
        },
        output: { voice: "marin" },
      },
    });

    const sessionJson = JSON.parse(String(form.get("session"))) as Record<string, unknown>;

    // The text runner's maxTokens must never become a realtime output cap.
    expect(sessionJson).not.toHaveProperty("max_output_tokens");

    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.url).toBe("wss://api.openai.com/v1/realtime?call_id=rtc_abc");
    expect(sockets[0]?.headers).toEqual({ authorization: "Bearer sk-test" });
  });

  it("emits patient transcripts with response.created timing", async () => {
    const { sockets, client, clock } = harness();
    const events: PatientTranscriptEvent[] = [];

    await client.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: (event) => events.push(event),
    });

    const socket = sockets[0]!;
    clock.value = 2_000;
    socket.emit(
      "message",
      JSON.stringify({ type: "response.created", response: { id: "resp_1" } }),
    );
    clock.value = 9_500;
    socket.emit(
      "message",
      JSON.stringify({
        type: "response.output_audio_transcript.done",
        response_id: "resp_1",
        transcript: "It hurts when I breathe.",
      }),
    );

    expect(events).toEqual([
      { text: "It hurts when I breathe.", startedAtMs: 2_000, endedAtMs: 9_500 },
    ]);
  });

  it("ignores malformed sideband messages", async () => {
    const { sockets, client } = harness();
    const events: PatientTranscriptEvent[] = [];

    await client.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: (event) => events.push(event),
    });

    const socket = sockets[0]!;
    socket.emit("message", "not json");
    socket.emit("message", JSON.stringify({ type: "session.updated" }));
    socket.emit("message", Buffer.from(JSON.stringify({ type: "error" })));

    expect(events).toEqual([]);
  });

  it("handles turn diagnostic events and logs the turn gap", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const { sockets, client, clock } = harness();
      const events: PatientTranscriptEvent[] = [];

      await client.createCall({
        sdp: "offer",
        session: sessionConfig,
        signal: new AbortController().signal,
        onPatientTranscript: (event) => events.push(event),
      });

      const socket = sockets[0]!;
      clock.value = 1_500;
      socket.emit(
        "message",
        JSON.stringify({ type: "input_audio_buffer.speech_started", item_id: "item_1" }),
      );
      clock.value = 2_000;
      socket.emit(
        "message",
        JSON.stringify({ type: "input_audio_buffer.speech_stopped", item_id: "item_1" }),
      );
      clock.value = 2_100;
      socket.emit(
        "message",
        JSON.stringify({ type: "input_audio_buffer.committed", item_id: "item_1" }),
      );
      clock.value = 2_500;
      socket.emit(
        "message",
        JSON.stringify({ type: "response.created", response: { id: "resp_1" } }),
      );
      socket.emit(
        "message",
        JSON.stringify({ type: "response.done", response: { id: "resp_1", status: "completed" } }),
      );

      expect(events).toEqual([]);
      expect(info).toHaveBeenCalledWith(
        expect.stringContaining("call rtc_abc"),
        expect.objectContaining({ itemId: "item_1", sinceSpeechStoppedMs: 100 }),
      );
      expect(info).toHaveBeenCalledWith(
        expect.stringContaining("response.created on call rtc_abc"),
        expect.objectContaining({ responseId: "resp_1", turnGapMs: 500 }),
      );
      expect(info).toHaveBeenCalledWith(
        expect.stringContaining("response.done on call rtc_abc"),
        expect.objectContaining({ status: "completed" }),
      );
      expect(warn).not.toHaveBeenCalled();
    } finally {
      info.mockRestore();
      warn.mockRestore();
    }
  });

  it("hangs up and closes the sideband when the signal aborts", async () => {
    const { fetchMock, sockets, client } = harness();
    const controller = new AbortController();
    const onClosed = vi.fn();

    await client.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: controller.signal,
      onPatientTranscript: () => {},
      onClosed,
    });

    fetchMock.mockImplementation(async () => emptyResponse(404));
    controller.abort();

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];

    expect(url).toBe("https://api.openai.com/v1/realtime/calls/rtc_abc/hangup");
    expect(init.method).toBe("POST");
    expect(sockets[0]?.closed).toBe(true);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("ignores a 404 when hanging up an already finished call", async () => {
    const fetchMock = vi.fn(async () => emptyResponse(404));
    const client = createOpenAiRealtimeClient({
      apiKey: "sk-test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.hangup("rtc_missing")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws RealtimeError on call creation failure", async () => {
    const fetchMock = vi.fn(async () =>
      ({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers(),
        text: async () => "invalid api key",
      }) as unknown as Response,
    );
    const client = createOpenAiRealtimeClient({
      apiKey: "sk-test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const pending = client.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: () => {},
    });

    await expect(pending).rejects.toBeInstanceOf(RealtimeError);
    await expect(pending).rejects.toThrow(/401/);
    await expect(pending).rejects.toThrow(/invalid api key/);
  });

  it("requires a Location header for the call id", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers(),
      text: async () => "v=0\r\nanswer",
    }) as unknown as Response);
    const client = createOpenAiRealtimeClient({
      apiKey: "sk-test",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.createCall({
        sdp: "offer",
        session: sessionConfig,
        signal: new AbortController().signal,
        onPatientTranscript: () => {},
      }),
    ).rejects.toThrow(/Location/);
  });
});

describe("getRealtime", () => {
  it("uses the mock without a key", () => {
    expect(getRealtime().provider).toBe("mock");
  });

  it("uses the mock when REALTIME_MOCK=1 even with a key", () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.REALTIME_MOCK = "1";

    expect(getRealtime().provider).toBe("mock");
  });

  it("uses OpenAI when OPENAI_API_KEY is set", () => {
    process.env.OPENAI_API_KEY = "sk-test";

    expect(getRealtime().provider).toBe("openai");
  });
});

describe("mock realtime client", () => {
  it("returns a fake call and records a hangup on abort", async () => {
    process.env.REALTIME_MOCK = "1";
    const realtime = getRealtime();
    const controller = new AbortController();
    const events: PatientTranscriptEvent[] = [];
    const onClosed = vi.fn();

    const call = await realtime.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: controller.signal,
      onPatientTranscript: (event) => events.push(event),
      onClosed,
    });

    expect(call.callId).toBe("rtc_mock_1");
    expect(call.sdpAnswer.startsWith("v=0")).toBe(true);
    expect(getMockCalls()).toEqual([
      { callId: "rtc_mock_1", session: sessionConfig, startedAtMs: expect.any(Number) },
    ]);

    emitMockPatientTranscript(call.callId, "I feel dizzy.", {
      startedAtMs: 1_200,
      endedAtMs: 2_400,
    });

    expect(events).toEqual([
      { text: "I feel dizzy.", startedAtMs: 1_200, endedAtMs: 2_400 },
    ]);

    controller.abort();

    expect(getMockHangups()).toEqual(["rtc_mock_1"]);
    expect(getMockCalls()).toEqual([]);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("hangs up explicitly and ignores unknown calls", async () => {
    process.env.REALTIME_MOCK = "1";
    const realtime = getRealtime();
    const controller = new AbortController();
    const onClosed = vi.fn();

    const call = await realtime.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: controller.signal,
      onPatientTranscript: () => {},
      onClosed,
    });

    await hangupCall(call.callId);
    await hangupCall("rtc_missing");

    expect(getMockHangups()).toEqual([call.callId]);
    expect(onClosed).toHaveBeenCalledTimes(1);

    controller.abort();
    expect(getMockHangups()).toEqual([call.callId]);
  });

  it("resets calls, hangups and the call counter", async () => {
    process.env.REALTIME_MOCK = "1";
    const realtime = getRealtime();
    const controller = new AbortController();

    await realtime.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: controller.signal,
      onPatientTranscript: () => {},
    });

    resetRealtimeMock();

    expect(getMockCalls()).toEqual([]);
    expect(getMockHangups()).toEqual([]);

    const again = await realtime.createCall({
      sdp: "offer",
      session: sessionConfig,
      signal: new AbortController().signal,
      onPatientTranscript: () => {},
    });

    expect(again.callId).toBe("rtc_mock_1");
  });
});
