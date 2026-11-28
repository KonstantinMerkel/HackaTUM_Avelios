import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  ChartLineIcon,
  ClipboardCheckIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  MicIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { SessionMode } from "@app/shared";
import { useStartCase } from "@/components/session/use-start-case";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const startCase = useStartCase();
  const [mode, setMode] = useState<SessionMode>("text");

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
            the briefing, choose text or voice for the conversation, and review your feedback right
            after.
          </p>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Conversation style
            </span>
            <div className="mode-toggle" role="group" aria-label="Conversation style">
              <Button
                data-testid="start-mode-text"
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={mode === "text"}
                onClick={() => setMode("text")}
              >
                <MessageSquareIcon data-icon="inline-start" />
                Text
              </Button>
              <Button
                data-testid="start-mode-voice"
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={mode === "voice"}
                onClick={() => setMode("voice")}
              >
                <MicIcon data-icon="inline-start" />
                Voice
              </Button>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
              {mode === "voice"
                ? "Voice mode is a spoken conversation with the simulated patient. Your microphone is recorded for the transcript; feedback appears after the call."
                : "Text mode is the default: type your questions and read the patient's replies."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              data-testid="start-case"
              size="lg"
              onClick={() => startCase.mutate(mode)}
              disabled={startCase.isPending}
            >
              {startCase.isPending ? (
                <LoaderCircleIcon className="animate-spin" aria-hidden />
              ) : mode === "voice" ? (
                <MicIcon data-icon="inline-start" />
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
          text="Ask your questions in text or voice and keep an eye on the timer."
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
