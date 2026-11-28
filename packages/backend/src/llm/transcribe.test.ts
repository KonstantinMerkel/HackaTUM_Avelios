import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGroqClient } from "./groq.js";
import { createMockClient, registerMockHandler, resetMockHandlers } from "./mock.js";

const ENV_KEYS = ["GROQ_API_KEY", "GROQ_BASE_URL", "GROQ_MODEL_TRANSCRIBER"] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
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

  vi.unstubAllGlobals();
  resetMockHandlers();
});

const audioInput = {
  audio: new Uint8Array([1, 2, 3, 4]),
  filename: "student.webm",
  mimeType: "audio/webm",
};

function jsonResponse(status: number, value: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: new Headers(),
    text: async () => JSON.stringify(value),
    json: async () => value,
  } as unknown as Response;
}

describe("mock transcribe", () => {
  it("returns deterministic timed segments by default", async () => {
    const result = await createMockClient().transcribe(audioInput);

    expect(result.text).toContain("chest pain");
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]).toMatchObject({ start: 0.4, end: 3.2 });
    expect(result.segments[1]?.start).toBeGreaterThan(result.segments[0]?.end ?? 0);
  });

  it("uses a registered transcriber handler and passes the audio input", async () => {
    const seen: string[] = [];
    const unregister = registerMockHandler("transcriber", (_messages, opts, input) => {
      expect(opts.role).toBe("transcriber");
      seen.push(input?.filename ?? "");
      return {
        text: "Where does it hurt?",
        segments: [{ start: 1, end: 2, text: "Where does it hurt?" }],
      };
    });

    const result = await createMockClient().transcribe(audioInput);

    expect(seen).toEqual(["student.webm"]);
    expect(result).toEqual({
      text: "Where does it hurt?",
      segments: [{ start: 1, end: 2, text: "Where does it hurt?" }],
    });

    unregister();
    const after = await createMockClient().transcribe(audioInput);
    expect(after.segments).toHaveLength(2);
  });

  it("turns a plain handler string into one segment", async () => {
    registerMockHandler("transcriber", () => "It started yesterday.");

    const result = await createMockClient().transcribe(audioInput);

    expect(result.text).toBe("It started yesterday.");
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]).toMatchObject({ start: 0, text: "It started yesterday." });
    expect(result.segments[0]?.end).toBeGreaterThan(0);
  });
});

describe("Groq transcribe", () => {
  it("posts multipart audio and maps verbose_json segments", async () => {
    process.env.GROQ_API_KEY = "test-key";
    process.env.GROQ_BASE_URL = "https://groq.test/openai/v1";

    const body = {
      task: "transcribe",
      language: "en",
      duration: 3.4,
      text: " Hello there. Any pain?",
      segments: [
        {
          id: 0,
          seek: 0,
          start: 0.2,
          end: 1.4,
          text: " Hello there.",
          avg_logprob: -0.1,
          no_speech_prob: 0.01,
        },
        {
          id: 1,
          seek: 0,
          start: 1.6,
          end: 3.2,
          text: " Any pain?",
          avg_logprob: -0.2,
          no_speech_prob: 0.02,
        },
      ],
    };
    const fetchMock = vi.fn(async () => jsonResponse(200, body));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createGroqClient().transcribe({
      ...audioInput,
      language: "de",
    });

    expect(result).toEqual({
      text: " Hello there. Any pain?",
      segments: [
        { start: 0.2, end: 1.4, text: "Hello there." },
        { start: 1.6, end: 3.2, text: "Any pain?" },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe("https://groq.test/openai/v1/audio/transcriptions");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ authorization: "Bearer test-key" });

    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("model")).toBe("whisper-large-v3-turbo");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.get("language")).toBe("de");
    expect(form.get("timestamp_granularities[]")).toBe("segment");

    const file = form.get("file");
    expect(file).toBeInstanceOf(Blob);
    expect((file as File).name).toBe("student.webm");
    await expect((file as Blob).arrayBuffer()).resolves.toHaveProperty("byteLength", 4);
  });

  it("honours GROQ_MODEL_TRANSCRIBER", async () => {
    process.env.GROQ_API_KEY = "test-key";
    process.env.GROQ_MODEL_TRANSCRIBER = "whisper-large-v3";
    const fetchMock = vi.fn(async () => jsonResponse(200, { text: "Hi", segments: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await createGroqClient().transcribe(audioInput);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.body as FormData).get("model")).toBe("whisper-large-v3");
  });

  it("strips MIME parameters so the multipart file stays a supported type", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () => jsonResponse(200, { text: "Hi", segments: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await createGroqClient().transcribe({
      ...audioInput,
      mimeType: "audio/webm;codecs=opus",
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const file = (init.body as FormData).get("file") as File;

    expect(file.name).toBe("student.webm");
    expect(file.type).toBe("audio/webm");
  });

  it("falls back to one segment when Groq returns text without segments", async () => {
    process.env.GROQ_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { text: " Hi there. ", duration: 2.5 })),
    );

    const result = await createGroqClient().transcribe(audioInput);

    expect(result).toEqual({
      text: " Hi there. ",
      segments: [{ start: 0, end: 2.5, text: "Hi there." }],
    });
  });

  it("rejects HTTP errors with status and body", async () => {
    process.env.GROQ_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { error: { message: "invalid api key" } })),
    );

    const pending = createGroqClient().transcribe(audioInput);

    await expect(pending).rejects.toThrow(/401/);
    await expect(pending).rejects.toThrow(/invalid api key/);
  });

  it("surfaces a project model-permission error with the provider message", async () => {
    process.env.GROQ_API_KEY = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(403, {
          error: {
            message:
              "The model `whisper-large-v3-turbo` is blocked at the project level. Please have a project admin enable this model in the project settings.",
            type: "permissions_error",
            code: "model_permission_blocked_project",
          },
        }),
      ),
    );

    const pending = createGroqClient().transcribe(audioInput);

    await expect(pending).rejects.toThrow(/403/);
    await expect(pending).rejects.toThrow(/blocked at the project level/);
  });

  it("rejects a response without text", async () => {
    process.env.GROQ_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(200, { segments: [] })));

    await expect(createGroqClient().transcribe(audioInput)).rejects.toThrow();
  });
});
