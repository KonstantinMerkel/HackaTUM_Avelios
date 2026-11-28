import {
  EndSessionRequestSchema,
  OrderInvestigationRequestSchema,
  SendMessageRequestSchema,
  StartSessionRequestSchema,
  VoiceAudioUploadQuerySchema,
  type VoiceAudioUploadResult,
} from "@app/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { SessionError } from "../session/errors.js";
import {
  endSession,
  getSession,
  getSessionDetail,
  getSessionReveal,
  orderInvestigation,
  shareSession,
  sendStudentMessage,
  startSession,
  startVoiceCall,
  submitVoiceAudio,
  toSessionView,
} from "../session/index.js";

/** Groq's speech-to-text upload limit on the free tier. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

function respondWithSessionError(c: Context, error: unknown) {
  if (error instanceof SessionError) {
    return c.json({ error: error.message }, error.status);
  }

  console.error("[session] request failed", error);
  return c.json({ error: "Session request failed" }, 500);
}

export const sessionRoutes = new Hono()
  .post("/", zValidator("json", StartSessionRequestSchema), async (c) => {
    try {
      const { mode, patientSetId, draftId } = c.req.valid("json");
      const session = await startSession({
        mode,
        ...(patientSetId ? { patientSetId } : {}),
        ...(draftId ? { draftId } : {}),
      });
      return c.json(toSessionView(session), 201);
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .get("/:id", (c) => {
    const detail = getSessionDetail(c.req.param("id"));

    if (!detail) {
      return c.json({ error: "Session not found" }, 404);
    }

    return c.json(detail);
  })
  .get("/:id/reveal", (c) => {
    try {
      return c.json(getSessionReveal(c.req.param("id")));
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .post("/:id/share", (c) => {
    try {
      return c.json({ token: shareSession(c.req.param("id")) });
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .post("/:id/investigations", zValidator("json", OrderInvestigationRequestSchema), (c) => {
    try {
      const { investigation, created } = orderInvestigation(
        c.req.param("id"),
        c.req.valid("json").testId,
      );
      return c.json(investigation, created ? 201 : 200);
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .post("/:id/messages", zValidator("json", SendMessageRequestSchema), (c) => {
    const sessionId = c.req.param("id");
    const session = getSession(sessionId);

    if (!session) {
      return c.json({ error: "Session not found" }, 404);
    }

    if (session.status === "ended") {
      return c.json({ error: "Session has ended" }, 409);
    }

    const { text } = c.req.valid("json");

    return streamSSE(c, async (stream) => {
      try {
        for await (const event of sendStudentMessage(sessionId, text)) {
          if (event.type === "token") {
            await stream.writeSSE({
              event: "token",
              data: JSON.stringify({ token: event.token }),
            });
          } else {
            await stream.writeSSE({
              event: "mood",
              data: JSON.stringify({ mood: event.mood }),
            });
          }
        }

        await stream.writeSSE({
          event: "done",
          data: JSON.stringify({ sessionId }),
        });
      } catch (error) {
        await stream.writeSSE({
          event: "error",
          data: JSON.stringify({
            message: error instanceof Error ? error.message : "Patient reply failed",
          }),
        });

        // A time-limit auto-end also closes the turn, so clients stop reading.
        if (error instanceof SessionError && error.code === "time_limit") {
          await stream.writeSSE({
            event: "done",
            data: JSON.stringify({ sessionId }),
          });
        }
      }
    });
  })
  .post("/:id/voice/call", async (c) => {
    // SDP lines must stay CRLF-terminated; trimming drops the final line ending.
    const sdp = await c.req.text();

    if (!sdp.trim()) {
      return c.json({ error: "An SDP offer body is required" }, 400);
    }

    try {
      const { sdpAnswer } = await startVoiceCall(c.req.param("id"), sdp);
      return c.body(sdpAnswer, 200, { "content-type": "application/sdp" });
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .post("/:id/voice/audio", async (c) => {
    const query = VoiceAudioUploadQuerySchema.safeParse({
      offsetMs: c.req.query("offsetMs"),
    });

    if (!query.success) {
      return c.json({ error: "offsetMs must be a non-negative integer" }, 400);
    }

    const body = await c.req.parseBody().catch(() => undefined);
    const file = body?.file;

    if (!(file instanceof File)) {
      return c.json({ error: "A multipart file field named 'file' is required" }, 400);
    }

    if (file.size > MAX_AUDIO_BYTES) {
      return c.json({ error: "Audio file exceeds the 25 MB limit" }, 413);
    }

    try {
      const result = await submitVoiceAudio(c.req.param("id"), {
        audio: new Uint8Array(await file.arrayBuffer()),
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        offsetMs: query.data.offsetMs,
      });

      return c.json({ ok: true, utterances: result.utterances } satisfies VoiceAudioUploadResult);
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  })
  .post("/:id/end", zValidator("json", EndSessionRequestSchema), (c) => {
    try {
      const { suspectedDiagnosis, nextSteps } = c.req.valid("json");
      return c.json(
        toSessionView(endSession(c.req.param("id"), "student", suspectedDiagnosis, nextSteps)),
      );
    } catch (error) {
      return respondWithSessionError(c, error);
    }
  });
