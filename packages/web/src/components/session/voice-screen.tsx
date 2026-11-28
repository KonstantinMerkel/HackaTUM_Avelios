import type { SessionView } from "@app/shared";
import {
  CircleAlertIcon,
  FlaskConicalIcon,
  LoaderCircleIcon,
  MicIcon,
  MicOffIcon,
  SquareIcon,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { EndSessionDialog } from "./end-session-dialog";
import { InvestigationOverlay } from "./investigation-overlay";
import { PatientAvatar, patientAvatarSeed } from "./patient-avatar";
import { SessionTimer } from "./session-timer";
import { StudentNotes } from "./student-notes";
import { sexLabel } from "./time";
import { useElapsed } from "./use-elapsed";
import { useVoiceSession } from "./use-voice-session";

export interface VoiceScreenProps {
  session: SessionView;
}

/**
 * The live voice conversation. There is no text transcript here; the patient's
 * and the student's turns appear on the feedback page after the recording has
 * been transcribed.
 */
export function VoiceScreen({ session }: VoiceScreenProps) {
  const voice = useVoiceSession(session.id);
  const [endOpen, setEndOpen] = useState(false);
  const [testsOpen, setTestsOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const investigations = voice.detail?.investigations ?? [];
  const penaltyMs = (voice.detail?.session.penaltyMinutes ?? session.penaltyMinutes) * 60_000;
  const hardLimitMs = session.hardLimitMinutes * 60_000;
  // The session clock: real time plus the time ordered tests take.
  const elapsedMs = useElapsed(session.startedAt, null) + penaltyMs;
  const live = voice.phase === "live";
  const { setTalking } = voice;
  const keysActive = live && !voice.isEnding && !endOpen && !testsOpen;

  // Hold S to talk, T opens the test overlay. Keys are ignored while typing in
  // a field or while a dialog is open.
  useEffect(() => {
    if (!keysActive) {
      setTalking(false);
      return;
    }

    const editable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || editable(event.target)) {
        return;
      }

      const key = event.key.toLowerCase();

      if (key === "s") {
        event.preventDefault();
        setTalking(true);
      } else if (key === "t") {
        event.preventDefault();
        setTalking(false);
        setTestsOpen(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "s") {
        setTalking(false);
      }
    };
    const onBlur = () => setTalking(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [keysActive, setTalking]);
  const busy = voice.phase === "connecting" || voice.isEnding;

  useEffect(() => {
    const audio = audioRef.current;

    if (audio && voice.remoteStream) {
      audio.srcObject = voice.remoteStream;
      void audio.play().catch(() => {
        // Autoplay can be blocked; the user can start the case again.
      });
    }
  }, [voice.remoteStream]);

  return (
    <div
      data-testid="voice-screen"
      className="conversation-panel flex h-[calc(100dvh-9rem)] min-h-[32rem] flex-col"
    >
      <div className="conversation-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-lg leading-tight font-medium">{session.patientName}</h1>
            <Badge variant="outline">Voice consultation</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {session.age} years / {sexLabel(session.sex)} / spoken conversation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SessionTimer
            elapsedMs={elapsedMs}
            hardLimitMs={hardLimitMs}
            penaltyMs={penaltyMs}
            ended={voice.phase === "ended"}
          />
          <Button
            data-testid="order-investigation"
            variant="outline"
            onClick={() => setTestsOpen(true)}
            disabled={!live || voice.isEnding}
            title="Order a test (T)"
          >
            <FlaskConicalIcon data-icon="inline-start" />
            Tests
            <kbd className="ml-1 rounded border px-1 text-[10px] text-muted-foreground">T</kbd>
          </Button>
          <Button
            data-testid="end-conversation"
            variant="outline"
            onClick={() => setEndOpen(true)}
            disabled={!live || voice.isEnding}
          >
            <SquareIcon data-icon="inline-start" />
            End conversation
          </Button>
        </div>
      </div>

      <Separator />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <div className="conversation-transcript flex min-h-0 flex-1 flex-col items-center justify-center gap-6">
          <audio ref={audioRef} autoPlay playsInline className="hidden" aria-hidden />

          {voice.uploadNotice ? (
            <Alert data-testid="voice-upload-notice" className="max-w-md">
              <CircleAlertIcon />
              <AlertDescription>{voice.uploadNotice}</AlertDescription>
            </Alert>
          ) : null}

          {voice.phase === "error" ? (
            <div className="flex w-full max-w-md flex-col items-center gap-3 text-center">
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertDescription>
                  {voice.error ?? "The voice call could not be started."}
                </AlertDescription>
              </Alert>
              <Button data-testid="voice-retry" onClick={voice.retry}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              <div className="voice-patient flex flex-col items-center gap-1">
                <PatientAvatar
                  age={session.age}
                  sex={session.sex}
                  seed={patientAvatarSeed(session.patientName, session.age, session.sex)}
                  mood={voice.demeanour ?? session.demeanour ?? "neutral"}
                  speaking={live && voice.patientSpeaking}
                  listening={live && (voice.talking || voice.studentSpeaking)}
                  getLevel={voice.getPatientLevel}
                />
                <p className="text-xs text-muted-foreground">
                  {voice.phase === "connecting"
                    ? "Connecting..."
                    : voice.phase === "ended"
                      ? "Conversation ended"
                      : voice.patientSpeaking
                        ? "Speaking..."
                        : voice.talking || voice.studentSpeaking
                          ? "Listening to you"
                          : "Listening"}
                </p>
              </div>

              <div className="flex flex-col items-center gap-2 text-center">
                <p
                  data-testid="voice-status"
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  {busy ? (
                    <LoaderCircleIcon
                      className="size-4 animate-spin text-muted-foreground"
                      aria-hidden
                    />
                  ) : null}
                  {voice.phase === "connecting"
                    ? "Connecting your microphone and the patient..."
                    : voice.phase === "ended"
                      ? "The conversation has ended. Preparing your feedback..."
                      : `Live with ${session.patientName}`}
                </p>
                <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                  {voice.phase === "ended"
                    ? "Your recording is being transcribed. The feedback page updates automatically."
                    : "Hold S (or the talk button) while you speak and release it to let the patient answer. Press T to order a test. The transcript appears on the feedback page."}
                </p>
              </div>

              <div className="voice-stage">
                <SpeakerIndicator
                  testId="voice-student-speaking"
                  label="You"
                  speaking={voice.studentSpeaking}
                  tone="student"
                />
                <SpeakerIndicator
                  testId="voice-patient-speaking"
                  label={session.patientName}
                  speaking={voice.patientSpeaking}
                  tone="patient"
                />
              </div>
            </>
          )}
        </div>

        <aside className="conversation-transcript flex shrink-0 flex-col border-t md:w-80 md:border-t-0 md:border-l">
          <StudentNotes sessionId={session.id} investigations={investigations} className="flex-1" />
        </aside>
      </div>

      <div className="conversation-composer flex flex-wrap items-center justify-between gap-3">
        <Button
          data-testid="voice-talk"
          variant={voice.talking ? "default" : "outline"}
          aria-pressed={voice.talking}
          disabled={!live}
          className="touch-none select-none"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            setTalking(true);
          }}
          onPointerUp={() => setTalking(false)}
          onPointerCancel={() => setTalking(false)}
          onContextMenu={(event) => event.preventDefault()}
        >
          {voice.talking ? (
            <MicIcon data-icon="inline-start" />
          ) : (
            <MicOffIcon data-icon="inline-start" />
          )}
          {voice.talking ? "Talking... release to send" : "Hold to talk"}
          <kbd className="ml-1 rounded border px-1 text-[10px] opacity-70">S</kbd>
        </Button>
        <p className="text-xs text-muted-foreground">
          {live
            ? "The timer and the backend enforce the hard limit, including test time."
            : "Microphone access is required for voice mode."}
        </p>
      </div>

      <InvestigationOverlay
        open={testsOpen}
        onOpenChange={setTestsOpen}
        ordered={investigations}
        remainingMs={hardLimitMs - elapsedMs}
        onOrder={voice.orderInvestigation}
      />

      <EndSessionDialog
        open={endOpen}
        onOpenChange={(open) => {
          if (open) {
            voice.clearEndError();
          }

          setEndOpen(open);
        }}
        onSubmit={(input) => {
          void voice.requestEnd(input);
        }}
        isSubmitting={voice.isEnding}
        error={voice.endError}
      />
    </div>
  );
}

interface SpeakerIndicatorProps {
  testId: string;
  label: string;
  speaking: boolean;
  tone: "student" | "patient";
}

function SpeakerIndicator({ testId, label, speaking, tone }: SpeakerIndicatorProps) {
  return (
    <div
      data-testid={testId}
      data-speaking={speaking ? "true" : "false"}
      className="voice-indicator"
      data-tone={tone}
      style={{ "--voice-pulse": speaking ? "1" : "0" } as CSSProperties}
    >
      <span className="voice-indicator-dot" aria-hidden />
      <div className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">
          {speaking ? "Speaking" : "Listening"}
        </span>
      </div>
      <span className="sr-only" aria-live="polite">
        {speaking ? `${label} is speaking` : `${label} is listening`}
      </span>
    </div>
  );
}
