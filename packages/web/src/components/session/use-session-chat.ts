import type { PatientDemeanour, SessionDetail } from "@app/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { streamSessionMessage } from "@/lib/sse";

export interface PendingStudentMessage {
  text: string;
  startMs: number;
}

export interface SessionChat {
  pendingStudent: PendingStudentMessage | null;
  streamedReply: string | null;
  /** Epoch milliseconds when the first reply token arrived. */
  streamedReplyAt: number | null;
  /** Mood from the latest streamed turn, until the session query catches up. */
  liveMood: PatientDemeanour | null;
  isStreaming: boolean;
  error: string | null;
  ended: boolean;
  send: (text: string) => Promise<void>;
  dismissError: () => void;
}

/** A mood that misses the SSE grace window is persisted slightly later. */
const LATE_MOOD_REFETCH_MS = 3_000;

/**
 * Owns the in-flight patient turn. The official transcript lives in the
 * session query; the pending student bubble and the streamed reply are local
 * until the server has persisted both turns and the query refetches.
 */
export function useSessionChat(sessionId: string): SessionChat {
  const queryClient = useQueryClient();
  const [pendingStudent, setPendingStudent] = useState<PendingStudentMessage | null>(null);
  const [streamedReply, setStreamedReply] = useState<string | null>(null);
  const [streamedReplyAt, setStreamedReplyAt] = useState<number | null>(null);
  const [liveMood, setLiveMood] = useState<PatientDemeanour | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const lateMoodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLateMoodTimer = useCallback(() => {
    if (lateMoodTimerRef.current !== null) {
      clearTimeout(lateMoodTimerRef.current);
      lateMoodTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearLateMoodTimer();
    };
  }, [clearLateMoodTimer]);

  const refreshSession = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["session", sessionId] }),
    [queryClient, sessionId],
  );

  const sessionHasEnded = useCallback(() => {
    const detail = queryClient.getQueryData<SessionDetail>(["session", sessionId]);
    return detail?.session.status === "ended";
  }, [queryClient, sessionId]);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();

      if (!text || streamingRef.current) {
        return;
      }

      streamingRef.current = true;
      clearLateMoodTimer();
      const controller = new AbortController();
      abortRef.current = controller;
      let received = "";
      let moodEventReceived = false;

      setError(null);
      setEnded(false);
      setIsStreaming(true);
      setPendingStudent({ text, startMs: Date.now() });
      setStreamedReply(null);
      setStreamedReplyAt(null);

      try {
        for await (const event of streamSessionMessage({
          sessionId,
          text,
          signal: controller.signal,
        })) {
          if (event.event === "token") {
            if (received === "") {
              setStreamedReplyAt(Date.now());
            }

            received += event.token;
            setStreamedReply(received);
          } else if (event.event === "mood") {
            // Keep the face on the newest mood even after the session query
            // refetches, so the SVG does not flip back for a frame.
            moodEventReceived = true;
            setLiveMood(event.mood);
          } else if (event.event === "error") {
            throw new Error(event.message);
          }
        }

        await refreshSession();

        // The refetched session is authoritative now: its `demeanour` already
        // carries the mood the SSE event announced, and dropping the local
        // value lets a newer stored mood show instead of masking it.
        setLiveMood(null);

        // The refetch brings the persisted student turn and patient reply in
        // the same batch, so drop the local copies now instead of after the
        // finally block and avoid a frame with both pairs on screen.
        setPendingStudent(null);
        setStreamedReply(null);
        setStreamedReplyAt(null);

        if (sessionHasEnded()) {
          setEnded(true);
        } else if (!moodEventReceived) {
          // The assessment may have missed the 2.5 s SSE window and persisted
          // just after this refetch. One late refetch picks it up.
          lateMoodTimerRef.current = setTimeout(() => {
            lateMoodTimerRef.current = null;
            void refreshSession();
          }, LATE_MOOD_REFETCH_MS);
        }
      } catch (cause) {
        if (controller.signal.aborted) {
          return;
        }

        const message =
          cause instanceof Error ? cause.message : "The patient could not reply.";

        // The server may have ended the session at the hard time limit, which
        // surfaces as a failed stream. Check the persisted status before
        // showing a generic error.
        await refreshSession();

        if (
          sessionHasEnded() ||
          /time limit|limit reached|session has ended|already ended/i.test(message)
        ) {
          setEnded(true);
          setError("The conversation has ended. Open your feedback to review it.");
        } else {
          setError(message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsStreaming(false);
          setPendingStudent(null);
          setStreamedReply(null);
          setStreamedReplyAt(null);
        }

        streamingRef.current = false;
        abortRef.current = null;
      }
    },
    [clearLateMoodTimer, refreshSession, sessionHasEnded, sessionId],
  );

  const dismissError = useCallback(() => setError(null), []);

  return {
    pendingStudent,
    streamedReply,
    streamedReplyAt,
    liveMood,
    isStreaming,
    error,
    ended,
    send,
    dismissError,
  };
}
