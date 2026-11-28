import type {
  ChecklistItem,
  NewMedicalRecord,
  NewPersona,
  Session,
  Sex,
} from "@app/shared";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { db } from "../db/client.js";
import { feedback, personas, records, sessions, utterances } from "../db/schema.js";
import { evaluateSession, getFeedback } from "../evaluation/index.js";
import { registerMockHandler, resetMockHandlers } from "../llm/index.js";
import {
  emitMockPatientTranscript,
  getMockCalls,
  getMockHangups,
  resetRealtime,
  resetRealtimeMock,
} from "../realtime/index.js";
import {
  endSession,
  getSession,
  getSessionDetail,
  isVoiceEvaluationPending,
  resetVoiceRuntime,
  setVoiceEvaluationTimeoutMs,
  startSession,
  startVoiceCall,
  submitVoiceAudio,
} from "./index.js";

vi.mock("../evaluation/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../evaluation/index.js")>();
  return { ...actual, evaluateSession: vi.fn(actual.evaluateSession) };
});

const evaluateMock = vi.mocked(evaluateSession);

const checklist: ChecklistItem[] = [
  { id: "c1", category: "current complaint", finding: "pain radiates to the left arm" },
  { id: "c2", category: "medication", finding: "takes metoprolol daily" },
];

function recordValues(sex: Sex = "female"): NewMedicalRecord {
  return {
    source: "test",
    age: 54,
    sex,
    chiefComplaint: "chest pain for two days",
    historyOfPresentIllness:
      "The pain started two days ago while walking upstairs. It feels tight and spreads to the left arm.",
    preExistingConditions: ["hypertension"],
    medication: ["metoprolol"],
    allergies: ["penicillin"],
    familyHistory: ["father had a heart attack at 60"],
    socialHistory: ["smokes 10 cigarettes per day", "works as a teacher"],
    diagnosis: "acute myocardial infarction",
    topics: ["acute chest pain", "cardiology"],
    complexity: "medium",
    expectedDurationMinutes: 12,
    hardLimitMinutes: 18,
    briefing: "A 54-year-old woman presents with chest pain.",
    checklist,
  };
}

function personaValues(): NewPersona {
  return {
    personalityTraits: ["anxious", "talkative when nervous"],
    baselineEmotion: "worried",
    talkativeness: "medium",
    healthLiteracy: "low",
    speechStyle: "short answers",
    concerns: ["fear of a heart attack"],
  };
}

function seedPair(suffix = "1"): void {
  db.insert(records)
    .values({
      id: `record-${suffix}`,
      contentHash: `hash-record-${suffix}`,
      ...recordValues(),
    })
    .run();
  db.insert(personas)
    .values({
      id: `persona-${suffix}`,
      contentHash: `hash-persona-${suffix}`,
      ...personaValues(),
    })
    .run();
}

async function createVoiceSession(): Promise<Session> {
  seedPair();
  return startSession({ mode: "voice" });
}

/** Flushes the microtask queue used by the asynchronous post-session pipeline. */
async function flushPipeline(): Promise<void> {
  for (let index = 0; index < 500; index += 1) {
    await Promise.resolve();
  }
}


beforeEach(() => {
  process.env.REALTIME_MOCK = "1";
  resetRealtime();
  resetRealtimeMock();
  resetVoiceRuntime();
  resetMockHandlers();
  setVoiceEvaluationTimeoutMs(60_000);
  evaluateMock.mockClear();

  db.delete(utterances).run();
  db.delete(feedback).run();
  db.delete(sessions).run();
  db.delete(records).run();
  db.delete(personas).run();
});

afterEach(() => {
  vi.useRealTimers();
  resetVoiceRuntime();
  resetRealtimeMock();
  resetRealtime();
  resetMockHandlers();
  setVoiceEvaluationTimeoutMs(60_000);
  delete process.env.REALTIME_MOCK;
});

describe("startVoiceCall", () => {
  it("returns the SDP answer and persists patient transcripts relative to the session", async () => {
    const session = await createVoiceSession();

    const { sdpAnswer } = await startVoiceCall(session.id, "v=0\r\noffer");
    const [call] = getMockCalls();

    expect(sdpAnswer.startsWith("v=0")).toBe(true);
    expect(call?.session.instructions).toContain("## Voice delivery");
    expect(call?.callId).toBeTruthy();

    emitMockPatientTranscript(call!.callId, "It hurts when I breathe.", {
      startedAtMs: session.startedAt + 1_200,
      endedAtMs: session.startedAt + 3_400,
    });

    const detail = getSessionDetail(session.id);

    expect(detail?.utterances).toHaveLength(1);
    expect(detail?.utterances[0]).toMatchObject({
      speaker: "patient",
      text: "It hurts when I breathe.",
      startMs: 1_200,
      endMs: 3_400,
    });
  });

  it("rejects text sessions and ended sessions", async () => {
    seedPair("1");
    const textSession = await startSession({ mode: "text" });
    seedPair("2");
    const voiceSession = await startSession({ mode: "voice" });

    await expect(startVoiceCall(textSession.id, "v=0")).rejects.toMatchObject({
      code: "wrong_mode",
      status: 409,
    });

    endSession(voiceSession.id, "student");

    await expect(startVoiceCall(voiceSession.id, "v=0")).rejects.toMatchObject({
      code: "ended",
      status: 409,
    });
  });

  it("rejects a second call on the same session", async () => {
    const session = await createVoiceSession();
    await startVoiceCall(session.id, "v=0\r\noffer");

    await expect(startVoiceCall(session.id, "v=0\r\noffer-2")).rejects.toMatchObject({
      code: "call_active",
      status: 409,
    });
  });
});

describe("voice time limit", () => {
  it("ends at the hard limit with time_limit and records a hangup", async () => {
    const session = await createVoiceSession();
    vi.useFakeTimers();
    vi.setSystemTime(session.startedAt + 1_000);

    await startVoiceCall(session.id, "v=0\r\noffer");
    const callId = getMockCalls()[0]?.callId;

    expect(callId).toBeTruthy();

    await vi.advanceTimersByTimeAsync(session.hardLimitMinutes * 60_000);

    const ended = getSession(session.id);

    expect(ended?.status).toBe("ended");
    expect(ended?.endReason).toBe("time_limit");
    expect(getMockHangups()).toContain(callId);
    expect(getMockCalls()).toEqual([]);
    expect(isVoiceEvaluationPending(session.id)).toBe(true);
  });
});

describe("endSession for voice", () => {
  it("aborts the call, records a hangup and is idempotent", async () => {
    const session = await createVoiceSession();
    await startVoiceCall(session.id, "v=0\r\noffer");
    const callId = getMockCalls()[0]?.callId;

    const first = endSession(session.id, "student");
    const second = endSession(session.id, "student", "heart attack");

    expect(first.status).toBe("ended");
    expect(first.endReason).toBe("student");
    expect(second.endedAt).toBe(first.endedAt);
    expect(second.suspectedDiagnosis).toBe("heart attack");
    expect(getMockHangups().filter((id) => id === callId)).toHaveLength(1);
    expect(getMockCalls()).toEqual([]);
  });

  it("defers evaluation until the audio upload and runs the pipeline once", async () => {
    const session = await createVoiceSession();
    vi.useFakeTimers();
    vi.setSystemTime(session.startedAt + 5_000);

    await startVoiceCall(session.id, "v=0\r\noffer");
    const callId = getMockCalls()[0]!.callId;

    emitMockPatientTranscript(callId, "It hurts here.", {
      startedAtMs: session.startedAt + 7_000,
      endedAtMs: session.startedAt + 8_000,
    });

    registerMockHandler("transcriber", () => ({
      text: "First part second part. Third part.",
      segments: [
        { start: 0, end: 0.9, text: "First part" },
        { start: 1, end: 1.9, text: "second part" },
        { start: 2.2, end: 2.8, text: "Third part" },
      ],
    }));
    const result = await submitVoiceAudio(session.id, {
      audio: new Uint8Array([1, 2, 3]),
      filename: "student.webm",
      mimeType: "audio/webm",
      offsetMs: 0,
    });

    expect(result.utterances).toBe(2);

    endSession(session.id, "student");
    await flushPipeline();

    expect(evaluateMock).toHaveBeenCalledTimes(1);

    const detail = getSessionDetail(session.id);
    const transcript = detail?.utterances ?? [];

    expect(transcript.map((utterance) => utterance.speaker)).toEqual([
      "student",
      "patient",
      "student",
    ]);
    expect(transcript[0]).toMatchObject({
      text: "First part second part",
      startMs: 5_000,
      endMs: 6_900,
    });
    expect(transcript[1]).toMatchObject({
      text: "It hurts here.",
      startMs: 7_000,
      endMs: 8_000,
    });
    expect(transcript[2]).toMatchObject({
      text: "Third part",
      startMs: 7_200,
      endMs: 7_800,
    });

    endSession(session.id, "student");
    await flushPipeline();

    expect(evaluateMock).toHaveBeenCalledTimes(1);
    expect(getFeedback(session.id)).toBeDefined();
  });

  it("evaluates after the fallback timeout without audio", async () => {
    const session = await createVoiceSession();
    setVoiceEvaluationTimeoutMs(500);

    await startVoiceCall(session.id, "v=0\r\noffer");
    endSession(session.id, "student");

    expect(isVoiceEvaluationPending(session.id)).toBe(true);

    const pendingResponse = await app.request(`/api/sessions/${session.id}/feedback`);

    expect(pendingResponse.status).toBe(202);
    await expect(pendingResponse.json()).resolves.toEqual({ status: "pending" });

    await vi.waitFor(() => expect(getFeedback(session.id)).toBeDefined(), { timeout: 2_000 });
    expect(evaluateMock).toHaveBeenCalledTimes(1);
    expect(isVoiceEvaluationPending(session.id)).toBe(false);
  });

  it("surfaces a transcription failure and still evaluates", async () => {
    const session = await createVoiceSession();

    await startVoiceCall(session.id, "v=0\r\noffer");
    registerMockHandler("transcriber", () => {
      throw new Error("Groq transcription failed with 403: model permission blocked");
    });
    endSession(session.id, "student");

    const pending = submitVoiceAudio(session.id, {
      audio: new Uint8Array([1]),
      filename: "student.webm",
      mimeType: "audio/webm",
      offsetMs: 0,
    });

    await expect(pending).rejects.toMatchObject({
      code: "transcription_failed",
      status: 502,
    });
    await expect(pending).rejects.toThrow(/403/);

    await flushPipeline();

    expect(getFeedback(session.id)).toBeDefined();
    expect(evaluateMock).toHaveBeenCalledTimes(1);
  });
});

describe("voice routes", () => {
  it("starts a voice session, exchanges SDP and uploads audio", async () => {
    seedPair();

    const startResponse = await app.request("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "voice" }),
    });
    const view = (await startResponse.json()) as { id: string; mode: string };

    expect(startResponse.status).toBe(201);
    expect(view.mode).toBe("voice");

    const sdpResponse = await app.request(`/api/sessions/${view.id}/voice/call`, {
      method: "POST",
      headers: { "content-type": "application/sdp" },
      body: "v=0\r\no=- 0 0 IN IP4 127.0.0.1",
    });

    expect(sdpResponse.status).toBe(200);
    expect(sdpResponse.headers.get("content-type")).toContain("application/sdp");
    expect((await sdpResponse.text()).startsWith("v=0")).toBe(true);
    expect(getMockCalls()).toHaveLength(1);

    registerMockHandler("transcriber", () => ({
      text: "I have pain.",
      segments: [{ start: 0, end: 1, text: "I have pain." }],
    }));

    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "student.webm", { type: "audio/webm" }));

    const audioResponse = await app.request(
      `/api/sessions/${view.id}/voice/audio?offsetMs=250`,
      { method: "POST", body: form },
    );

    expect(audioResponse.status).toBe(200);
    await expect(audioResponse.json()).resolves.toEqual({ ok: true, utterances: 1 });

    const detail = (await (
      await app.request(`/api/sessions/${view.id}`)
    ).json()) as { utterances: Array<{ speaker: string; startMs: number; text: string }> };

    expect(detail.utterances).toHaveLength(1);
    expect(detail.utterances[0]?.speaker).toBe("student");
    expect(detail.utterances[0]?.text).toBe("I have pain.");
    expect(detail.utterances[0]?.startMs).toBeGreaterThanOrEqual(250);
  });

  it("rejects an audio upload without a file and a repeated upload", async () => {
    const session = await createVoiceSession();
    await startVoiceCall(session.id, "v=0\r\noffer");

    const empty = await app.request(`/api/sessions/${session.id}/voice/audio`, {
      method: "POST",
      body: new FormData(),
    });
    expect(empty.status).toBe(400);

    registerMockHandler("transcriber", () => ({ text: "Hi", segments: [] }));
    const form = () => {
      const data = new FormData();
      data.set("file", new File([new Uint8Array([1])], "student.webm", { type: "audio/webm" }));
      return data;
    };

    const first = await app.request(`/api/sessions/${session.id}/voice/audio`, {
      method: "POST",
      body: form(),
    });
    expect(first.status).toBe(200);

    const second = await app.request(`/api/sessions/${session.id}/voice/audio`, {
      method: "POST",
      body: form(),
    });
    expect(second.status).toBe(409);
    await expect(second.json()).resolves.toMatchObject({ error: expect.stringContaining("already") });
  });

  it("returns 502 when the recording cannot be transcribed", async () => {
    const session = await createVoiceSession();
    await startVoiceCall(session.id, "v=0\r\noffer");
    endSession(session.id, "student");

    registerMockHandler("transcriber", () => {
      throw new Error("Groq transcription failed with 403: model permission blocked");
    });

    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "student-audio.webm", {
      type: "audio/webm;codecs=opus",
    }));

    const response = await app.request(`/api/sessions/${session.id}/voice/audio`, {
      method: "POST",
      body: form,
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("could not be transcribed"),
    });

    // The deferred pipeline still runs, so the session does not stay pending.
    await vi.waitFor(() => expect(getFeedback(session.id)).toBeDefined(), { timeout: 2_000 });
  });

  it("returns 409 for the SDP endpoint on a text session", async () => {
    seedPair();
    const session = await startSession({ mode: "text" });

    const response = await app.request(`/api/sessions/${session.id}/voice/call`, {
      method: "POST",
      headers: { "content-type": "application/sdp" },
      body: "v=0",
    });

    expect(response.status).toBe(409);
  });
});
