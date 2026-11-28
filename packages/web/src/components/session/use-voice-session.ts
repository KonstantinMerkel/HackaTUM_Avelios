import type { PatientDemeanour } from "@app/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  startVoiceCall,
  uploadVoiceAudio,
  type VoiceCall,
  type VoiceRecording,
} from "@/lib/realtime";
import { setVoiceUploadNotice } from "@/lib/voice-notice";
import type { OrderedInvestigation, SessionDetail } from "@app/shared";
import {
  endSession,
  fetchSessionDetail,
  orderInvestigation as postInvestigation,
  type EndSessionInput,
} from "./queries";

export type VoicePhase = "connecting" | "live" | "ended" | "error";

export interface VoiceSessionController {
  phase: VoicePhase;
  error: string | null;
  studentSpeaking: boolean;
  patientSpeaking: boolean;
  /** Latest mood from the polled session; null until the first poll. */
  demeanour: PatientDemeanour | null;
  /** True while the push-to-talk key or button is held. */
  talking: boolean;
  /** Latest polled session detail: penalty minutes and ordered tests. */
  detail: SessionDetail | undefined;
  remoteStream: MediaStream | null;
  /** Latest RMS of the patient audio (0..1) for the avatar's animation loop. */
  getPatientLevel: () => number;
  isEnding: boolean;
  endError: Error | null;
  /** Non-blocking warning when the student transcript could not be saved. */
  uploadNotice: string | null;
  retry: () => void;
  setTalking: (talking: boolean) => void;
  orderInvestigation: (testId: string) => Promise<OrderedInvestigation>;
  requestEnd: (input?: EndSessionInput) => Promise<void>;
  clearEndError: () => void;
}

const SESSION_POLL_MS = 2000;
const ENDED_BEAT_MS = 700;
const NOTICE_BEAT_MS = 2200;

function asError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error("The conversation could not be ended.");
}

/**
 * Owns the WebRTC call, microphone recorder and end/upload flow for a voice
 * session. A remote close or a server-side time limit still uploads the
 * recording and opens feedback; explicit ends go through the end mutation
 * first so the backend hangs up promptly.
 */
export function useVoiceSession(sessionId: string): VoiceSessionController {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<VoicePhase>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [studentSpeaking, setStudentSpeaking] = useState(false);
  const [patientSpeaking, setPatientSpeaking] = useState(false);
  const [talking, setTalkingState] = useState(false);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isEnding, setIsEnding] = useState(false);
  const [endError, setEndError] = useState<Error | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const callRef = useRef<VoiceCall | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recordingRef = useRef<VoiceRecording | null>(null);
  const finishingRef = useRef(false);
  const uploadingRef = useRef(false);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);

  // A dedicated key keeps the session page on the voice screen while the
  // backend ends the session; the route's own query is invalidated only after
  // the recording has been uploaded.
  const statusQuery = useQuery({
    queryKey: ["session-status", sessionId],
    queryFn: () => fetchSessionDetail(sessionId),
    refetchInterval: phase === "live" ? SESSION_POLL_MS : false,
    refetchOnWindowFocus: false,
  });

  const stopRecording = useCallback(async (): Promise<VoiceRecording | null> => {
    if (recordingRef.current) {
      return recordingRef.current;
    }

    const call = callRef.current;

    if (!call) {
      return null;
    }

    callRef.current = null;
    const recording = await call.stop();
    recordingRef.current = recording;

    return recording;
  }, []);

  const uploadRecording = useCallback(
    async (recording: VoiceRecording | null): Promise<string | null> => {
      if (!recording) {
        const message =
          "The conversation audio was not available, so your student turns are missing from the feedback.";
        console.error(`[voice] no recording available for session ${sessionId}`);
        setUploadNotice(message);
        return message;
      }

      if (recording.blob.size === 0) {
        const message =
          "No microphone audio was captured, so your student turns are missing from the feedback.";
        console.error(
          `[voice] empty recording for session ${sessionId} (${recording.mimeType})`,
        );
        setUploadNotice(message);
        return message;
      }

      if (uploadingRef.current) {
        return null;
      }

      uploadingRef.current = true;

      try {
        const utterances = await uploadVoiceAudio({
          sessionId,
          blob: recording.blob,
          mimeType: recording.mimeType,
          offsetMs: recording.offsetMs,
        });

        if (utterances === 0) {
          const message =
            "The recording was transcribed, but no student speech was detected. Feedback scores the patient turns only.";
          console.warn(
            `[voice] upload for session ${sessionId} produced no student utterances`,
            {
              bytes: recording.blob.size,
              mimeType: recording.mimeType,
              offsetMs: recording.offsetMs,
            },
          );
          setUploadNotice(message);
          return message;
        }

        console.info(
          `[voice] uploaded ${recording.blob.size} bytes for session ${sessionId}: ${utterances} student utterances`,
        );
        setUploadNotice(null);
        return null;
      } catch (cause) {
        // Never swallow this: the backend also evaluates without student turns
        // after its fallback timeout, but the student must know what happened.
        console.error(
          `[voice] audio upload or transcription failed for session ${sessionId}`,
          cause,
        );
        const message =
          cause instanceof Error
            ? `Your student transcript could not be saved: ${cause.message}`
            : "Your student transcript could not be saved. Feedback will score the patient turns only.";
        setUploadNotice(message);
        return message;
      } finally {
        uploadingRef.current = false;
      }
    },
    [sessionId],
  );

  const goToFeedback = useCallback(
    async (notice: string | null) => {
      if (notice) {
        setVoiceUploadNotice(sessionId, notice);
      }

      queryClient.removeQueries({ queryKey: ["session-status", sessionId] });
      await queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      await queryClient.invalidateQueries({ queryKey: ["feedback", sessionId] });
      await new Promise((resolve) =>
        window.setTimeout(resolve, notice ? NOTICE_BEAT_MS : ENDED_BEAT_MS),
      );
      await navigate({
        to: "/session/$sessionId/feedback",
        params: { sessionId },
      });
    },
    [navigate, queryClient, sessionId],
  );

  /** Remote hangup, network loss or a server-side time limit. */
  const finishInvoluntary = useCallback(async () => {
    if (finishingRef.current) {
      return;
    }

    finishingRef.current = true;
    setIsEnding(true);
    setPhase("ended");

    let recording: VoiceRecording | null = null;

    try {
      recording = await stopRecording();
    } catch (cause) {
      console.error("[voice] stopping the recorder failed", cause);
    }

    try {
      // Idempotent on the backend: it may already have ended at the hard limit.
      await endSession(sessionId);
    } catch {
      // The upload below is still accepted for an active voice session, and
      // the backend timer ends it. Feedback polling covers the rest.
    }

    const notice = await uploadRecording(recording);
    await goToFeedback(notice);
  }, [endSession, goToFeedback, sessionId, stopRecording, uploadRecording]);

  const begin = useCallback(async () => {
    if (startingRef.current || callRef.current) {
      return;
    }

    startingRef.current = true;
    setPhase("connecting");
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const call = await startVoiceCall({
        sessionId,
        signal: controller.signal,
        onConnected: () => {
          if (mountedRef.current) {
            setPhase("live");
          }
        },
        onClosed: () => {
          if (mountedRef.current) {
            void finishInvoluntary();
          }
        },
        onSpeaking: (speaker, speaking) => {
          if (!mountedRef.current) {
            return;
          }

          if (speaker === "student") {
            setStudentSpeaking(speaking);
          } else {
            setPatientSpeaking(speaking);
          }
        },
        onError: (message) => {
          if (mountedRef.current) {
            setError(message);
            setPhase("error");
          }
        },
      });

      if (controller.signal.aborted) {
        await call.stop();
        return;
      }

      callRef.current = call;
      setRemoteStream(call.remoteStream);
      setPhase((current) => (current === "error" ? current : "live"));
    } catch (cause) {
      if (controller.signal.aborted) {
        return;
      }

      setError(
        cause instanceof Error ? cause.message : "The voice call could not be started.",
      );
      setPhase("error");
    } finally {
      startingRef.current = false;
    }
  }, [finishInvoluntary, sessionId]);

  const retry = useCallback(() => {
    abortRef.current?.abort();

    const call = callRef.current;
    callRef.current = null;

    if (call) {
      void call.stop().catch(() => {});
    }

    setRemoteStream(null);
    setError(null);
    setTalkingState(false);
    setStudentSpeaking(false);
    setPatientSpeaking(false);
    setUploadNotice(null);
    void begin();
  }, [begin]);

  const requestEnd = useCallback(
    async (input: EndSessionInput = {}) => {
      if (finishingRef.current) {
        return;
      }

      finishingRef.current = true;
      setIsEnding(true);
      setEndError(null);

      let recording: VoiceRecording | null = null;

      try {
        recording = await stopRecording();
      } catch (cause) {
        console.error("[voice] stopping the recorder failed", cause);
      }

      try {
        await endSession(sessionId, input);
      } catch (cause) {
        finishingRef.current = false;
        setIsEnding(false);
        setEndError(asError(cause));
        return;
      }

      const notice = await uploadRecording(recording);
      await goToFeedback(notice);
    },
    [goToFeedback, sessionId, stopRecording, uploadRecording],
  );

  const setTalking = useCallback((next: boolean) => {
    if (!callRef.current && next) {
      return;
    }

    callRef.current?.setTalking(next);
    setTalkingState(next);
  }, []);

  const orderInvestigation = useCallback(
    async (testId: string) => {
      const result = await postInvestigation(sessionId, testId);
      // Only the voice status query is refreshed: invalidating the route's
      // session query could swap the voice screen out before the upload.
      await queryClient.invalidateQueries({ queryKey: ["session-status", sessionId] });
      return result;
    },
    [queryClient, sessionId],
  );

  const clearEndError = useCallback(() => setEndError(null), []);

  const getPatientLevel = useCallback(() => callRef.current?.getPatientLevel() ?? 0, []);

  const demeanour = statusQuery.data?.session.demeanour ?? null;

  useEffect(() => {
    mountedRef.current = true;
    // Deferring by one task lets StrictMode's first mount clean up before the
    // microphone is requested, so the dev double-mount does not race itself.
    const timer = window.setTimeout(() => {
      void begin();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      mountedRef.current = false;
      abortRef.current?.abort();
      const call = callRef.current;
      callRef.current = null;

      if (call) {
        void call.stop().catch(() => {});
      }
    };
  }, [begin]);

  useEffect(() => {
    if (phase !== "live") {
      return;
    }

    if (statusQuery.data?.session.status === "ended") {
      void finishInvoluntary();
    }
  }, [statusQuery.data?.session.status, finishInvoluntary, phase]);

  return {
    phase,
    error,
    studentSpeaking,
    patientSpeaking,
    demeanour,
    talking,
    detail: statusQuery.data,
    remoteStream,
    getPatientLevel,
    isEnding,
    endError,
    uploadNotice,
    retry,
    setTalking,
    orderInvestigation,
    requestEnd,
    clearEndError,
  };
}
