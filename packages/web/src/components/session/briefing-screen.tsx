import type { SessionView } from "@app/shared";
import { ArrowRightIcon, ClockIcon, TimerIcon } from "lucide-react";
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
import { sexLabel } from "./time";

export interface BriefingScreenProps {
  session: SessionView;
  onBegin: () => void;
}

export function BriefingScreen({ session, onBegin }: BriefingScreenProps) {
  return (
    <Card data-testid="briefing" className="mx-auto w-full max-w-2xl">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Text consultation</Badge>
          <Badge variant="secondary">{session.age} years</Badge>
          <Badge variant="secondary">{sexLabel(session.sex)}</Badge>
        </div>
        <CardTitle className="text-xl">{session.patientName}</CardTitle>
        <CardDescription>Read the briefing, then begin the conversation.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
          {session.briefing}
        </p>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3">
            <ClockIcon className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
            <div>
              <dt className="text-xs text-muted-foreground">Expected duration</dt>
              <dd className="text-sm font-medium">{session.expectedDurationMinutes} minutes</dd>
            </div>
          </div>
          <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3">
            <TimerIcon className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
            <div>
              <dt className="text-xs text-muted-foreground">Hard time limit</dt>
              <dd className="text-sm font-medium">{session.hardLimitMinutes} minutes</dd>
            </div>
          </div>
        </dl>
      </CardContent>
      <CardFooter className="justify-end">
        <Button data-testid="begin-conversation" onClick={onBegin}>
          Begin conversation
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
      </CardFooter>
    </Card>
  );
}
