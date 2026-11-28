import type { ReactNode } from "react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon, LoaderCircleIcon, RotateCcwIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FeedbackView } from "@/components/feedback";
import { ShareButton } from "@/components/feedback/share-button";
import { feedbackQuery, sessionDetailQuery } from "@/components/session/queries";
import { formatDateTime, sexLabel } from "@/components/session/time";
import { useStartCase } from "@/components/session/use-start-case";
import { clearVoiceUploadNotice, getVoiceUploadNotice } from "@/lib/voice-notice";

export const Route = createFileRoute("/session/$sessionId/feedback")({
  validateSearch: (search: Record<string, unknown>): { u?: string } => ({
    u: typeof search.u === "string" && search.u.length > 0 ? search.u : undefined,
  }),
  component: FeedbackPage,
});

function FeedbackPage() {
  const { sessionId } = Route.useParams();
  const { u } = Route.useSearch();
  const detailQuery = useQuery(sessionDetailQuery(sessionId));
  const feedback = useQuery(feedbackQuery(sessionId));
  const startCase = useStartCase();
  const [uploadNotice, setUploadNotice] = useState(() => getVoiceUploadNotice(sessionId));

  if (detailQuery.isError) {
    return (
      <FeedbackShell>
        <Card>
          <CardHeader>
            <CardTitle>Feedback unavailable</CardTitle>
            <CardDescription>{detailQuery.error.message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/">Back to start</Link>
            </Button>
            <Button
              onClick={() => {
                void detailQuery.refetch();
              }}
            >
              <RotateCcwIcon data-icon="inline-start" />
              Try again
            </Button>
          </CardContent>
        </Card>
      </FeedbackShell>
    );
  }

  if (!detailQuery.data) {
    return (
      <FeedbackShell>
        <FeedbackSkeleton />
      </FeedbackShell>
    );
  }

  const { session, utterances } = detailQuery.data;

  return (
    <FeedbackShell>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Direct feedback
          </p>
          <h1 className="font-heading text-2xl leading-tight font-semibold">{session.patientName}</h1>
          <p className="text-sm text-muted-foreground">
            {session.age} years / {sexLabel(session.sex)} / {formatDateTime(session.startedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            data-testid="next-case"
            onClick={() => startCase.mutate({})}
            disabled={startCase.isPending}
          >
            {startCase.isPending ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <ArrowRightIcon data-icon="inline-start" />
            )}
            Next case
          </Button>
          <ShareButton sessionId={sessionId} />
          <Button variant="outline" asChild>
            <Link to="/dashboard">Dashboard</Link>
          </Button>
        </div>
      </header>

      {uploadNotice ? (
        <Alert data-testid="voice-upload-notice">
          <CircleAlertIcon />
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>{uploadNotice}</span>
            <button
              type="button"
              className="font-medium underline underline-offset-4"
              onClick={() => {
                clearVoiceUploadNotice(sessionId);
                setUploadNotice(null);
              }}
            >
              Dismiss
            </button>
          </AlertDescription>
        </Alert>
      ) : null}

      {startCase.isError ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{startCase.error.message}</AlertDescription>
        </Alert>
      ) : null}

      {feedback.isError ? (
        <FeedbackPending
          sessionId={sessionId}
          message={feedback.error.message}
          isRetrying={feedback.isFetching}
          onRetry={() => {
            void feedback.refetch();
          }}
        />
      ) : feedback.data ? (
        <FeedbackView
          feedback={feedback.data}
          session={session}
          utterances={utterances}
          highlightUtteranceId={u}
        />
      ) : feedback.data === null ? (
        <FeedbackPreparing />
      ) : (
        <FeedbackSkeleton />
      )}
    </FeedbackShell>
  );
}

function FeedbackShell({ children }: { children: ReactNode }) {
  return (
    <div data-testid="feedback-page" className="flex flex-col gap-6">
      {children}
    </div>
  );
}

interface FeedbackPendingProps {
  sessionId: string;
  message: string;
  isRetrying: boolean;
  onRetry: () => void;
}

function FeedbackPending({
  sessionId,
  message,
  isRetrying,
  onRetry,
}: FeedbackPendingProps) {
  const sessionStillActive = /still active/i.test(message);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" aria-hidden />
          <CardTitle>Evaluating your conversation</CardTitle>
        </div>
        <CardDescription>
          {sessionStillActive
            ? "The conversation is still active. End it to see the feedback."
            : "The evaluation can take a moment. This page refreshes automatically and you can retry."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Alert>
          <CircleAlertIcon />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRetry} disabled={isRetrying}>
            {isRetrying ? (
              <LoaderCircleIcon className="animate-spin" aria-hidden />
            ) : (
              <RotateCcwIcon data-icon="inline-start" />
            )}
            Retry now
          </Button>
          <Button variant="outline" asChild>
            <Link to="/session/$sessionId" params={{ sessionId }}>
              Back to conversation
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function FeedbackPreparing() {
  return (
    <Card data-testid="feedback-pending">
      <CardHeader>
        <div className="flex items-center gap-2">
          <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" aria-hidden />
          <CardTitle>Preparing your transcript and feedback</CardTitle>
        </div>
        <CardDescription>
          The recording of your conversation is being transcribed and scored. This page refreshes
          automatically, usually within a minute.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          <p>Your student turns come from the call recording; patient turns come from the call itself.</p>
          <p>You can leave this page open. It will show the feedback as soon as it is ready.</p>
        </div>
      </CardContent>
    </Card>
  );
}

function FeedbackSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-56 rounded-xl" />
    </div>
  );
}
