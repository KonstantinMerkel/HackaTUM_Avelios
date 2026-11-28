import type { SessionDetail } from "@app/shared";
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
  isStreaming: boolean;
  error: string | null;
  ended: boolean;
  send: (text: string) => Promise<void>;
  dismissError: () => void;
}

/**
 * Owns the in-flight patient turn. The official transcript lives in the
 * session query; the pending student bubble and the streamed reply are local
 * until the server has persisted both turns and the query refetches.
 */
export function useSessionChat(sessionId: string): SessionChat {
  const queryClient = useQueryClient();
  const [pendingStudent, setPendingStudent] = useState<PendingStudentMessage | null>(null);
  const [streamedReply, setStreamedReply] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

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
      const controller = new AbortController();
      abortRef.current = controller;
      let received = "";

      setError(null);
      setEnded(false);
      setIsStreaming(true);
      setPendingStudent({ text, startMs: Date.now() });
      setStreamedReply("");

      try {
        for await (const event of streamSessionMessage({
          sessionId,
          text,
          signal: controller.signal,
        })) {
          if (event.event === "token") {
            received += event.token;
            setStreamedReply(received);
          } else if (event.event === "error") {
            throw new Error(event.message);
          }
        }

        await refreshSession();

        if (sessionHasEnded()) {
          setEnded(true);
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
        }

        streamingRef.current = false;
        abortRef.current = null;
      }
    },
    [refreshSession, sessionHasEnded, sessionId],
  );

  const dismissError = useCallback(() => setError(null), []);

  return {
    pendingStudent,
    streamedReply,
    isStreaming,
    error,
    ended,
    send,
    dismissError,
  };
}
