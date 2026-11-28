import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { LoaderCircleIcon } from "lucide-react";
import { useEffect } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FeedbackView } from "@/components/feedback";
import { sharedSessionQuery } from "@/components/session/queries";
import { formatDateTime, sexLabel } from "@/components/session/time";

export const Route = createFileRoute("/shared/$token")({
  component: SharedFeedbackPage,
});

/**
 * Somebody else's finished session, opened from a share link. It is read only:
 * there is no next case, no dashboard and no dev panel, because the viewer has
 * a token rather than a session of their own.
 */
function SharedFeedbackPage() {
  const { token } = Route.useParams();
  const queryClient = useQueryClient();
  const shared = useQuery(sharedSessionQuery(token));
  const data = shared.data;

  // The payload already carries the reveal, so seed it under the key the
  // reveal card reads. Without this the card would call a session route the
  // viewer has no id for.
  useEffect(() => {
    if (data) {
      queryClient.setQueryData(["session-reveal", data.session.id], data.reveal);
    }
  }, [data, queryClient]);

  if (shared.isError) {
    return (
      <SharedShell>
        <Card>
          <CardHeader>
            <CardTitle>This link does not work</CardTitle>
            <CardDescription>
              It may have been mistyped, or the session it pointed to is gone.
            </CardDescription>
          </CardHeader>
        </Card>
      </SharedShell>
    );
  }

  if (shared.isPending) {
    return (
      <SharedShell>
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </SharedShell>
    );
  }

  // Null means a voice session whose transcript is still being assembled.
  if (!data) {
    return (
      <SharedShell>
        <Alert data-testid="shared-pending">
          <LoaderCircleIcon className="animate-spin" aria-hidden />
          <AlertDescription>
            This conversation is still being evaluated. The page updates by itself.
          </AlertDescription>
        </Alert>
      </SharedShell>
    );
  }

  const { session, utterances, feedback } = data;

  return (
    <SharedShell>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Shared feedback
          </p>
          <h1 className="font-heading text-2xl leading-tight font-semibold">
            {session.patientName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {session.age} years / {sexLabel(session.sex)} / {formatDateTime(session.startedAt)}
          </p>
        </div>
        <Badge variant="secondary">Read only</Badge>
      </header>

      <FeedbackView
        feedback={feedback}
        session={session}
        utterances={utterances}
        selectMomentInPlace
      />
    </SharedShell>
  );
}

function SharedShell({ children }: { children: React.ReactNode }) {
  return (
    <div data-testid="shared-feedback-page" className="flex flex-col gap-6">
      {children}
    </div>
  );
}
