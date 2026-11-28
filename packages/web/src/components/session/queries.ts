import { FeedbackSchema, SessionDetailSchema, SessionViewSchema } from "@app/shared";
import type { Feedback, SessionDetail, SessionView } from "@app/shared";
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

export interface StartSessionOptions {
  /** Scopes the draw to one patient set. Absent means the whole library. */
  patientSetId?: string;
}

export async function startSession(options: StartSessionOptions = {}): Promise<SessionView> {
  const response = await api.api.sessions.$post({
    json: {
      mode: "text",
      ...(options.patientSetId ? { patientSetId: options.patientSetId } : {}),
    },
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionViewSchema.parse(await response.json());
}

export interface EndSessionInput {
  suspectedDiagnosis?: string;
  nextSteps?: string;
}

export async function endSession(sessionId: string, input: EndSessionInput = {}): Promise<SessionView> {
  const diagnosis = input.suspectedDiagnosis?.trim();
  const nextSteps = input.nextSteps?.trim();
  const response = await api.api.sessions[":id"].end.$post({
    param: { id: sessionId },
    json: {
      ...(diagnosis ? { suspectedDiagnosis: diagnosis } : {}),
      ...(nextSteps ? { nextSteps } : {}),
    },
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

export async function fetchFeedback(sessionId: string): Promise<Feedback> {
  const response = await api.api.sessions[":id"].feedback.$get({ param: { id: sessionId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return FeedbackSchema.parse(await response.json());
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
    // Evaluation runs on the first read and can take a moment. While the
    // request is failing or still pending, keep polling until it is ready.
    refetchInterval: (query) => (query.state.status === "error" ? 4000 : false),
    retry: false,
  });
