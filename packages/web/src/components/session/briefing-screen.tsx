import type { DraftView, SessionMode } from "@app/shared";
import {
  ArrowRightIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  MicIcon,
  TimerIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DevPanel } from "./dev-panel";
import { PatientAvatar, patientAvatarSeed } from "./patient-avatar";
import { sexLabel } from "./time";

export interface BriefingScreenProps {
  draft: DraftView;
  /** The mode the student picked; the session is created with it. */
  mode: SessionMode;
  onModeChange: (mode: SessionMode) => void;
  onBegin: () => void;
  isStarting?: boolean;
  error?: Error | null;
}

export function BriefingScreen({
  draft,
  mode,
  onModeChange,
  onBegin,
  isStarting = false,
  error = null,
}: BriefingScreenProps) {
  return (
    <Card data-testid="briefing" className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {mode === "voice" ? "Voice consultation" : "Text consultation"}
              </Badge>
              <Badge variant="secondary">{draft.age} years</Badge>
              <Badge variant="secondary">{sexLabel(draft.sex)}</Badge>
            </div>
            <CardTitle className="text-xl">{draft.patientName}</CardTitle>
            <CardDescription>Read the briefing, then begin the conversation.</CardDescription>
          </div>
          <div className="briefing-avatar">
            <PatientAvatar
              age={draft.age}
              sex={draft.sex}
              seed={patientAvatarSeed(draft.patientName, draft.age, draft.sex)}
              mood={draft.demeanour ?? "neutral"}
              speaking={false}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
          {draft.briefing}
        </p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3">
            <TimerIcon className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
            <div>
              <dt className="text-xs text-muted-foreground">Hard time limit</dt>
              <dd className="text-sm font-medium">{draft.hardLimitMinutes} minutes</dd>
            </div>
          </div>
        </dl>

        {draft.dev ? <DevPanel dev={draft.dev} /> : null}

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
              onClick={() => onModeChange("text")}
              disabled={isStarting}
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
              onClick={() => onModeChange("voice")}
              disabled={isStarting}
            >
              <MicIcon data-icon="inline-start" />
              Voice
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {mode === "voice"
              ? "A spoken conversation with the simulated patient. Your microphone is recorded for the transcript; feedback appears after the call."
              : "Type your questions and read the patient's replies."}
          </p>
        </div>

        {error ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="justify-end">
        <Button
          data-testid="begin-conversation"
          onClick={onBegin}
          disabled={isStarting}
        >
          {isStarting ? (
            <LoaderCircleIcon className="animate-spin" aria-hidden />
          ) : null}
          Begin conversation
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </CardFooter>
    </Card>
  );
}
