import { FeedbackPendingSchema, FeedbackSchema, SessionDetailSchema, SessionViewSchema } from "@app/shared";
import type { Feedback, SessionDetail, SessionMode, SessionView } from "@app/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface ErrorResponse {
  status: number;
  json: () => Promise<unknown>;
}

async function readErrorMessage(response: ErrorResponse): Promise<string> {
  try {
    const body = await response.json();

    if (typeof body === "object" && body !== null && "error" in body) {
      const message = (body as { error: unknown }).error;

      if (typeof message === "string" && message.length > 0) {
        return message;
      }
    }
  } catch {
    // Fall back to the status code when the body is not JSON.
  }

  return `Request failed (${response.status})`;
}

export async function startSession(mode: SessionMode = "text"): Promise<SessionView> {
  const response = await api.api.sessions.$post({ json: { mode } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionViewSchema.parse(await response.json());
}

export async function endSession(
  sessionId: string,
  suspectedDiagnosis?: string,
): Promise<SessionView> {
  const diagnosis = suspectedDiagnosis?.trim();
  const response = await api.api.sessions[":id"].end.$post({
    param: { id: sessionId },
    json: diagnosis ? { suspectedDiagnosis: diagnosis } : {},
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionViewSchema.parse(await response.json());
}

export async function fetchSessionDetail(sessionId: string): Promise<SessionDetail> {
  const response = await api.api.sessions[":id"].$get({ param: { id: sessionId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionDetailSchema.parse(await response.json());
}

export async function fetchFeedback(sessionId: string): Promise<Feedback | null> {
  const response = await api.api.sessions[":id"].feedback.$get({ param: { id: sessionId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  const body: unknown = await response.json();

  // 202 with { status: "pending" } while a voice transcript is assembled.
  if (FeedbackPendingSchema.safeParse(body).success) {
    return null;
  }

  return FeedbackSchema.parse(body);
}

export const sessionDetailQuery = (sessionId: string) =>
  queryOptions({
    queryKey: ["session", sessionId],
    queryFn: () => fetchSessionDetail(sessionId),
    refetchOnWindowFocus: false,
  });

export const feedbackQuery = (sessionId: string) =>
  queryOptions({
    queryKey: ["feedback", sessionId],
    queryFn: () => fetchFeedback(sessionId),
    refetchOnWindowFocus: false,
    // null means the voice transcript is still being prepared (HTTP 202), so
    // poll until the feedback is ready. Errors retry more slowly.
    refetchInterval: (query) => {
      if (query.state.data === null) {
        return 2000;
      }

      return query.state.status === "error" ? 4000 : false;
    },
    retry: false,
  });
