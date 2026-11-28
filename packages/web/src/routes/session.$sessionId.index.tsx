import type { SessionDetail, SessionView } from "@app/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { LoaderCircleIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ConversationScreen } from "@/components/session/conversation-screen";
import { EndSessionDialog } from "@/components/session/end-session-dialog";
import { VoiceScreen } from "@/components/session/voice-screen";
import {
  endSession,
  orderInvestigation,
  sessionDetailQuery,
  type EndSessionInput,
} from "@/components/session/queries";
import { formatClock } from "@/components/session/time";
import { useElapsed } from "@/components/session/use-elapsed";
import { useSessionChat } from "@/components/session/use-session-chat";

export const Route = createFileRoute("/session/$sessionId/")({
  component: SessionPage,
});

function SessionPage() {
  const { sessionId } = Route.useParams();
  const detailQuery = useQuery(sessionDetailQuery(sessionId));

  if (detailQuery.isPending) {
    return <SessionLoading />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <SessionError
        message={detailQuery.error?.message ?? "This session could not be loaded."}
        onRetry={() => {
          void detailQuery.refetch();
        }}
      />
    );
  }

  const { session } = detailQuery.data;

  if (session.status === "ended") {
    return <EndedSessionCard session={session} />;
  }

  return <ActiveSession detail={detailQuery.data} sessionId={sessionId} />;
}

interface ActiveSessionProps {
  detail: SessionDetail;
  sessionId: string;
}

function ActiveSession({ detail, sessionId }: ActiveSessionProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [endOpen, setEndOpen] = useState(false);
  const { session } = detail;
  const chat = useSessionChat(sessionId);
  const penaltyMs = session.penaltyMinutes * 60_000;
  // The session clock: real time plus the time ordered tests take.
  const elapsedMs = useElapsed(session.startedAt, session.endedAt) + penaltyMs;
  const hardLimitMs = session.hardLimitMinutes * 60_000;
  const autoEndedRef = useRef(false);

  const endMutation = useMutation({
    mutationFn: (input: EndSessionInput) => endSession(sessionId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      await navigate({
        to: "/session/$sessionId/feedback",
        params: { sessionId },
      });
    },
  });

  const { mutate: endNow } = endMutation;

  useEffect(() => {
    if (
      session.mode !== "text" ||
      autoEndedRef.current ||
      elapsedMs < hardLimitMs
    ) {
      return;
    }

    autoEndedRef.current = true;
    endNow({}, {
      // If the server already ended the session, still open the feedback.
      onError: async () => {
        await queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
        await navigate({
          to: "/session/$sessionId/feedback",
          params: { sessionId },
        });
      },
    });
  }, [elapsedMs, endNow, hardLimitMs, navigate, queryClient, session.mode, sessionId]);

  if (session.mode === "voice") {
    // Voice ends itself: it uploads the recording before opening feedback, so
    // the routed end mutation only handles text sessions.
    return <VoiceScreen session={session} />;
  }

  return (
    <>
      <ConversationScreen
        session={session}
        dev={detail.dev}
        utterances={detail.utterances}
        investigations={detail.investigations}
        penaltyMs={penaltyMs}
        onOrderInvestigation={async (testId) => {
          const result = await orderInvestigation(sessionId, testId);
          await queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
          return result;
        }}
        pendingStudent={chat.pendingStudent}
        streamedReply={chat.streamedReply}
        streamedReplyAt={chat.streamedReplyAt}
        liveMood={chat.liveMood}
        isStreaming={chat.isStreaming}
        elapsedMs={elapsedMs}
        error={chat.error}
        ended={chat.ended}
        onSend={(text) => {
          void chat.send(text);
        }}
        onEnd={() => {
          endMutation.reset();
          setEndOpen(true);
        }}
        onDismissError={chat.dismissError}
      />

      <EndSessionDialog
        open={endOpen}
        onOpenChange={(open) => {
          if (open) {
            endMutation.reset();
          }

          setEndOpen(open);
        }}
        onSubmit={(input) => endMutation.mutate(input)}
        isSubmitting={endMutation.isPending}
        error={endMutation.error}
      />
    </>
  );
}

function SessionLoading() {
  return (
    <Card className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </CardContent>
    </Card>
  );
}

interface SessionErrorProps {
  message: string;
  onRetry: () => void;
}

function SessionError({ message, onRetry }: SessionErrorProps) {
  return (
    <Card className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <CardTitle>Session unavailable</CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent>
        <Alert variant="destructive">
          <LoaderCircleIcon />
          <AlertDescription>
            The case may have been removed or the backend is not reachable.
          </AlertDescription>
        </Alert>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline" asChild>
          <Link to="/">Back to start</Link>
        </Button>
        <Button onClick={onRetry}>Try again</Button>
      </CardFooter>
    </Card>
  );
}

function EndedSessionCard({ session }: { session: SessionView }) {
  const durationMs = session.endedAt === null ? null : session.endedAt - session.startedAt;

  return (
    <Card className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <CardTitle>This conversation has ended</CardTitle>
        <CardDescription>
          {session.patientName}
          {durationMs === null ? "" : ` / ${formatClock(durationMs)}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          The evaluation is available on the feedback page. You can also start the next case right
          away.
        </p>
      </CardContent>
      <CardFooter className="justify-end">
        <Button asChild>
          <Link to="/session/$sessionId/feedback" params={{ sessionId: session.id }}>
            Review feedback
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
