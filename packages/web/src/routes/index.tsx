import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  ChartLineIcon,
  ClipboardCheckIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useStartCase } from "@/components/session/use-start-case";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const startCase = useStartCase();

  return (
    <div className="flex flex-col gap-6">
      <Card className="welcome-card">
        <CardHeader>
          <CardTitle className="text-2xl">Colloquium Medicum</CardTitle>
          <CardDescription className="text-base">
            Train history taking with simulated patients, whenever you want.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Every case pairs one medical record with one persona, so no conversation repeats. Read
            the briefing, take the history in text mode, and review your feedback right after.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              data-testid="start-case"
              size="lg"
              onClick={() => startCase.mutate()}
              disabled={startCase.isPending}
            >
              {startCase.isPending ? (
                <LoaderCircleIcon className="animate-spin" aria-hidden />
              ) : (
                <MessageSquareIcon data-icon="inline-start" />
              )}
              Start next case
            </Button>
            <Button variant="outline" size="lg" asChild>
              <Link to="/dashboard">
                <ChartLineIcon data-icon="inline-start" />
                View dashboard
              </Link>
            </Button>
          </div>

          {startCase.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{startCase.error.message}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <StepCard
          icon={<ArrowRightIcon className="size-4" aria-hidden />}
          title="Briefing"
          text="Read the setting and reason for the visit. The checklist stays hidden."
        />
        <StepCard
          icon={<MessageSquareIcon className="size-4" aria-hidden />}
          title="Conversation"
          text="Ask your questions in text mode and keep an eye on the timer."
        />
        <StepCard
          icon={<ClipboardCheckIcon className="size-4" aria-hidden />}
          title="Feedback"
          text="See what went well, what was missing, and the checklist you uncovered."
        />
      </div>
    </div>
  );
}

interface StepCardProps {
  icon: ReactNode;
  title: string;
  text: string;
}

function StepCard({ icon, title, text }: StepCardProps) {
  return (
    <Card size="sm" className="step-card h-full">
      <CardHeader>
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-full bg-muted text-muted-foreground">
            {icon}
          </span>
          <CardTitle>{title}</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{text}</p>
      </CardContent>
    </Card>
  );
}
