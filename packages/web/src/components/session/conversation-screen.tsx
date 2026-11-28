import type {
  OrderedInvestigation,
  PatientDemeanour,
  SessionDevInfo,
  SessionView,
  Utterance,
} from "@app/shared";
import { cn } from "cn";
import { CircleAlertIcon, FlaskConicalIcon, SendIcon, SquareIcon } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { DevPanel } from "./dev-panel";
import { InvestigationOverlay } from "./investigation-overlay";
import { PatientAvatar, patientAvatarSeed } from "./patient-avatar";
import { SessionTimer } from "./session-timer";
import { formatClock, sexLabel } from "./time";
import type { PendingStudentMessage } from "./use-session-chat";

export interface ConversationScreenProps {
  session: SessionView;
  dev?: SessionDevInfo;
  utterances: Utterance[];
  investigations: OrderedInvestigation[];
  /** Virtual time added by ordered tests; already included in `elapsedMs`. */
  penaltyMs: number;
  onOrderInvestigation: (testId: string) => Promise<OrderedInvestigation>;
  pendingStudent: PendingStudentMessage | null;
  streamedReply: string | null;
  streamedReplyAt: number | null;
  liveMood: PatientDemeanour | null;
  isStreaming: boolean;
  elapsedMs: number;
  error: string | null;
  ended: boolean;
  onSend: (text: string) => void;
  onEnd: () => void;
  onDismissError: () => void;
}

export function ConversationScreen({
  session,
  dev,
  utterances,
  investigations,
  penaltyMs,
  onOrderInvestigation,
  pendingStudent,
  streamedReply,
  streamedReplyAt,
  liveMood,
  isStreaming,
  elapsedMs,
  error,
  ended,
  onSend,
  onEnd,
  onDismissError,
}: ConversationScreenProps) {
  const [draft, setDraft] = useState("");
  const [testsOpen, setTestsOpen] = useState(false);
  const [testQuery, setTestQuery] = useState("");
  const hardLimitMs = session.hardLimitMinutes * 60_000;
  const timeline = [
    ...utterances.map((utterance) => ({ kind: "utterance" as const, atMs: utterance.startMs, utterance })),
    ...investigations.map((investigation) => ({
      kind: "investigation" as const,
      atMs: investigation.orderedAtMs,
      investigation,
    })),
  ].sort((a, b) => a.atMs - b.atMs);

  function openTests(query = "") {
    setTestQuery(query);
    setTestsOpen(true);
  }
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputDisabled = isStreaming || ended;
  // The patient's mouth moves while the reply is streaming in.
  const patientSpeaking = isStreaming && streamedReply !== null && streamedReply.length > 0;
  // Until the first token arrives the patient has not said anything yet, so
  // the transcript shows a waiting hint instead of an empty bubble.
  const waitingForReply = isStreaming && !patientSpeaking;

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: isStreaming ? "auto" : "smooth",
      block: "end",
    });
  }, [utterances.length, investigations.length, pendingStudent, streamedReply, isStreaming]);

  // Sending disables the input while the patient replies, and a disabled field
  // loses focus. Hand it back as soon as typing is possible again so the
  // student can keep asking without reaching for the mouse. The test overlay
  // owns the focus while it is open.
  useEffect(() => {
    if (!inputDisabled && !testsOpen) {
      inputRef.current?.focus();
    }
  }, [inputDisabled, testsOpen]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();

    if (!text || inputDisabled) {
      return;
    }

    setDraft("");

    // Slash commands open the test overlay instead of talking to the patient:
    // "/test trop", "/exam abdomen" or just "/ecg".
    const command = /^\/(?:(?:tests?|exam)(?:\s+|$))?(.*)$/i.exec(text);

    if (command) {
      openTests(command[1]?.trim() ?? "");
      return;
    }

    onSend(text);
  }

  return (
    <div className="conversation-panel flex h-[calc(100dvh-9rem)] min-h-[32rem] flex-col gap-3">
      <div className="conversation-header flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-lg leading-tight font-medium">{session.patientName}</h1>
          <p className="text-xs text-muted-foreground">
            {session.age} years / {sexLabel(session.sex)} / text consultation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SessionTimer
            elapsedMs={elapsedMs}
            hardLimitMs={hardLimitMs}
            penaltyMs={penaltyMs}
            ended={ended}
          />
          <Button
            data-testid="order-investigation"
            variant="outline"
            onClick={() => openTests()}
            disabled={ended}
            title="Order a test (or type / in the chat)"
          >
            <FlaskConicalIcon data-icon="inline-start" />
            Tests
          </Button>
          <Button
            data-testid="end-conversation"
            variant="outline"
            onClick={onEnd}
            disabled={isStreaming || ended}
          >
            <SquareIcon data-icon="inline-start" />
            End conversation
          </Button>
        </div>
      </div>

      <Separator />

      {dev ? <DevPanel dev={dev} className="shrink-0" /> : null}

      <div className="patient-stage flex items-center gap-4 rounded-xl border bg-muted/40 p-3">
        <PatientAvatar
          age={session.age}
          sex={session.sex}
          seed={patientAvatarSeed(session.patientName, session.age, session.sex)}
          mood={liveMood ?? session.demeanour ?? "neutral"}
          speaking={patientSpeaking}
        />
        <div className="text-sm text-muted-foreground">
          <p className="font-medium text-foreground">{session.patientName}</p>
          <p>{patientSpeaking ? "Speaking..." : waitingForReply ? "Thinking..." : "Listening"}</p>
        </div>
      </div>

      {error ? (
        <Alert variant={ended ? "default" : "destructive"}>
          <CircleAlertIcon />
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>{error}</span>
            {ended ? (
              <Link
                to="/session/$sessionId/feedback"
                params={{ sessionId: session.id }}
                className="font-medium underline underline-offset-4"
              >
                Open feedback
              </Link>
            ) : (
              <button
                type="button"
                onClick={onDismissError}
                className="font-medium underline underline-offset-4"
              >
                Dismiss
              </button>
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="conversation-transcript min-h-0 flex-1 overflow-y-auto p-3" aria-live="polite">
        {timeline.length === 0 && !pendingStudent && streamedReply === null ? (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <p className="max-w-sm text-sm text-muted-foreground">
              The patient is waiting. Start by asking about the reason for the visit. Type / to
              order a test.
            </p>
          </div>
        ) : null}

        <div className="flex flex-col gap-4">
          {timeline.map((entry) =>
            entry.kind === "utterance" ? (
              <MessageBubble
                key={entry.utterance.id}
                speaker={entry.utterance.speaker}
                text={entry.utterance.text}
                timeMs={entry.utterance.startMs}
                patientName={session.patientName}
              />
            ) : (
              <InvestigationEntry key={entry.investigation.id} investigation={entry.investigation} />
            ),
          )}

          {pendingStudent ? (
            <MessageBubble
              speaker="student"
              text={pendingStudent.text}
              timeMs={Math.max(0, pendingStudent.startMs - session.startedAt)}
              patientName={session.patientName}
              pending
            />
          ) : null}

          {waitingForReply ? (
            <div data-testid="patient-typing" className="typing-indicator">
              <span className="sr-only">{session.patientName} is thinking.</span>
              <span className="typing-dots" aria-hidden>
                <span />
                <span />
                <span />
              </span>
            </div>
          ) : null}

          {patientSpeaking && streamedReply !== null ? (
            <MessageBubble
              speaker="patient"
              text={streamedReply}
              timeMs={Math.max(
                0,
                (streamedReplyAt ?? pendingStudent?.startMs ?? session.startedAt) -
                  session.startedAt,
              )}
              patientName={session.patientName}
              streaming
            />
          ) : null}

          <div ref={endRef} />
        </div>
      </div>

      <form onSubmit={submit} className="conversation-composer flex items-center gap-2">
        <Input
          ref={inputRef}
          data-testid="chat-input"
          className="h-10"
          value={draft}
          onChange={(event) => {
            const value = event.target.value;

            // A lone "/" opens the test overlay right away.
            if (value === "/") {
              setDraft("");
              openTests();
              return;
            }

            setDraft(value);
          }}
          placeholder={
            ended
              ? "The conversation has ended"
              : isStreaming
                ? "Waiting for the patient..."
                : "Ask the patient a question, or type / to order a test..."
          }
          disabled={inputDisabled}
          autoComplete="off"
          autoFocus
          aria-label="Message to the patient"
        />
        <Button
          data-testid="send-message"
          type="submit"
          size="lg"
          disabled={inputDisabled || draft.trim().length === 0}
        >
          <SendIcon data-icon="inline-start" />
          Send
        </Button>
      </form>

      <InvestigationOverlay
        open={testsOpen}
        onOpenChange={setTestsOpen}
        initialQuery={testQuery}
        ordered={investigations}
        remainingMs={hardLimitMs - elapsedMs}
        onOrder={onOrderInvestigation}
      />
    </div>
  );
}

function InvestigationEntry({ investigation }: { investigation: OrderedInvestigation }) {
  return (
    <div data-testid="investigation-entry" className="investigation-entry">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <FlaskConicalIcon className="size-3.5" aria-hidden />
        <span className="font-medium">{investigation.name}</span>
        <span className="font-mono tabular-nums">{formatClock(investigation.orderedAtMs)}</span>
        <span>+{investigation.costMinutes} min</span>
      </div>
      <p className="text-sm leading-relaxed">{investigation.result}</p>
    </div>
  );
}

interface MessageBubbleProps {
  speaker: Utterance["speaker"];
  text: string;
  timeMs: number;
  patientName: string;
  pending?: boolean;
  streaming?: boolean;
}

function MessageBubble({
  speaker,
  text,
  timeMs,
  patientName,
  pending = false,
  streaming = false,
}: MessageBubbleProps) {
  const isStudent = speaker === "student";

  return (
    <div
      data-testid={isStudent ? "student-message" : "patient-message"}
      data-pending={pending ? "true" : undefined}
      className={cn("transcript-turn flex flex-col gap-2 items-start", isStudent ? "student-turn" : "patient-turn")}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium">{isStudent ? "You" : patientName}</span>
        <span className="font-mono tabular-nums">{formatClock(timeMs)}</span>
      </div>
      <div
        className={cn(
          "max-w-full text-sm leading-relaxed break-words whitespace-pre-wrap",
          isStudent
            ? "student-text text-foreground"
            : "patient-text text-foreground",
        )}
      >
        {text}
        {streaming ? (
          <span className="ml-0.5 inline-block h-4 w-1 animate-pulse bg-current align-text-bottom" />
        ) : null}
      </div>
    </div>
  );
}
