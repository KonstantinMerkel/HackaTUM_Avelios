import type { SessionMode } from "@app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { RotateCcwIcon } from "lucide-react";
import { useState } from "react";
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
import { BriefingScreen } from "@/components/session/briefing-screen";
import { draftQuery, startSession } from "@/components/session/queries";

export const Route = createFileRoute("/case/$draftId")({
  component: CaseDraftPage,
});

/**
 * The briefing for a selected case. The session is only created when the
 * student presses Begin conversation, so the session clock starts there.
 */
function CaseDraftPage() {
  const { draftId } = Route.useParams();
  const navigate = useNavigate();
  const draft = useQuery(draftQuery(draftId));
  // Voice is preselected; text stays one click away.
  const [mode, setMode] = useState<SessionMode>("voice");

  const start = useMutation({
    mutationFn: () => startSession({ draftId, mode }),
    onSuccess: async (session) => {
      await navigate({
        to: "/session/$sessionId",
        params: { sessionId: session.id },
      });
    },
  });

  if (draft.isPending) {
    return <DraftLoading />;
  }

  if (draft.isError || !draft.data) {
    return (
      <Card className="mx-auto w-full max-w-2xl">
        <CardHeader>
          <CardTitle>Case unavailable</CardTitle>
          <CardDescription>
            {draft.error?.message ?? "This case draft could not be loaded."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Drafts are kept for a day. Start a new case to choose another one.
          </p>
        </CardContent>
        <CardFooter className="justify-end gap-2">
          <Button variant="outline" asChild>
            <Link to="/">Back to start</Link>
          </Button>
          <Button
            onClick={() => {
              void draft.refetch();
            }}
          >
            <RotateCcwIcon data-icon="inline-start" />
            Try again
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <BriefingScreen
      draft={draft.data}
      mode={mode}
      onModeChange={(next) => {
        start.reset();
        setMode(next);
      }}
      onBegin={() => start.mutate()}
      isStarting={start.isPending}
      error={start.error}
    />
  );
}

function DraftLoading() {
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
