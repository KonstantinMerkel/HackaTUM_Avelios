import {
  DraftViewSchema,
  FeedbackPendingSchema,
  FeedbackSchema,
  OrderedInvestigationSchema,
  SessionDetailSchema,
  SessionRevealSchema,
  SessionViewSchema,
  ShareSessionResponseSchema,
  SharedSessionSchema,
} from "@app/shared";
import type {
  DraftView,
  Feedback,
  OrderedInvestigation,
  SessionDetail,
  SessionMode,
  SessionReveal,
  SessionView,
  SharedSession,
} from "@app/shared";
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

export interface StartSessionInput {
  mode?: SessionMode;
  draftId?: string;
}

export async function startSession(input: StartSessionInput = {}): Promise<SessionView> {
  const response = await api.api.sessions.$post({
    json: {
      mode: input.mode ?? "text",
      ...(input.draftId ? { draftId: input.draftId } : {}),
    },
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionViewSchema.parse(await response.json());
}

export interface StartCaseOptions {
  /** Scopes the draw to one patient set. Absent means the whole library. */
  patientSetId?: string;
}

/** Selects a case without starting it. */
export async function createDraft(options: StartCaseOptions = {}): Promise<DraftView> {
  const response = await api.api.drafts.$post({
    json: {
      ...(options.patientSetId ? { patientSetId: options.patientSetId } : {}),
    },
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return DraftViewSchema.parse(await response.json());
}

export async function fetchDraft(draftId: string): Promise<DraftView> {
  const response = await api.api.drafts[":id"].$get({ param: { id: draftId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return DraftViewSchema.parse(await response.json());
}

export interface EndSessionInput {
  suspectedDiagnosis?: string;
  nextSteps?: string;
}

export async function endSession(
  sessionId: string,
  input: EndSessionInput = {},
): Promise<SessionView> {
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

/** Orders one catalogue test; a repeated order returns the first result. */
export async function orderInvestigation(
  sessionId: string,
  testId: string,
): Promise<OrderedInvestigation> {
  const response = await api.api.sessions[":id"].investigations.$post({
    param: { id: sessionId },
    json: { testId },
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return OrderedInvestigationSchema.parse(await response.json());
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

/**
 * Mints (or re-reads) the share token for a finished session. Calling it twice
 * returns the same token, so a link already sent to someone keeps working.
 */
export async function shareSession(sessionId: string): Promise<string> {
  const response = await api.api.sessions[":id"].share.$post({ param: { id: sessionId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return ShareSessionResponseSchema.parse(await response.json()).token;
}

/** Read-only feedback behind a share token. Null while a voice session is still being prepared. */
export async function fetchSharedSession(token: string): Promise<SharedSession | null> {
  const response = await api.api.shared[":token"].$get({ param: { token } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  const body: unknown = await response.json();

  if (FeedbackPendingSchema.safeParse(body).success) {
    return null;
  }

  return SharedSessionSchema.parse(body);
}

export const sharedSessionQuery = (token: string) =>
  queryOptions({
    queryKey: ["shared", token],
    queryFn: () => fetchSharedSession(token),
    refetchOnWindowFocus: false,
    // Mirrors the feedback page: keep polling while a voice session is prepared.
    refetchInterval: (query) => (query.state.data === null ? 2000 : false),
    retry: false,
  });

/** The case and patient behind an ended session; the backend refuses it while active. */
export async function fetchSessionReveal(sessionId: string): Promise<SessionReveal> {
  const response = await api.api.sessions[":id"].reveal.$get({ param: { id: sessionId } });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return SessionRevealSchema.parse(await response.json());
}

export const sessionRevealQuery = (sessionId: string) =>
  queryOptions({
    queryKey: ["session-reveal", sessionId],
    queryFn: () => fetchSessionReveal(sessionId),
    refetchOnWindowFocus: false,
    retry: false,
  });

export const sessionDetailQuery = (sessionId: string) =>
  queryOptions({
    queryKey: ["session", sessionId],
    queryFn: () => fetchSessionDetail(sessionId),
    refetchOnWindowFocus: false,
  });

export const draftQuery = (draftId: string) =>
  queryOptions({
    queryKey: ["draft", draftId],
    queryFn: () => fetchDraft(draftId),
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
