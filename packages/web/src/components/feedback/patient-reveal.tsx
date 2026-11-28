import type { SessionReveal, SessionView } from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { EyeIcon, EyeOffIcon, LoaderCircleIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PatientAvatar, patientAvatarSeed } from "@/components/session/patient-avatar";
import type { Mood } from "@/components/session/patient-figure";
import { sessionRevealQuery } from "@/components/session/queries";
import { sexLabel } from "@/components/session/time";

/** A rough facial expression for the persona's baseline emotion. */
function moodFor(emotion: string): Mood {
  const value = emotion.toLowerCase();

  if (/angr|frustrat|irritab|annoy|hostile/.test(value)) {
    return "angry";
  }

  if (/sad|low|depress|tearful|worr|anxious|scared|afraid|fear/.test(value)) {
    return "worried";
  }

  if (/cheer|happy|upbeat|optimis/.test(value)) {
    return "relieved";
  }

  return "neutral";
}

export interface PatientRevealCardProps {
  session: SessionView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The teaser: the patient's figure and a reveal toggle. The revealed case
 * itself is PatientRevealDetails, shown full width by the feedback page. Once
 * revealed, the figure takes the persona's mood.
 */
export function PatientRevealCard({ session, open, onOpenChange }: PatientRevealCardProps) {
  const reveal = useQuery({ ...sessionRevealQuery(session.id), enabled: open });

  return (
    <section
      data-testid="patient-reveal"
      data-open={open}
      aria-labelledby="patient-reveal-title"
      className="flex items-center gap-4 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10"
    >
      <PatientAvatar
        age={session.age}
        sex={session.sex}
        seed={patientAvatarSeed(session.patientName, session.age, session.sex)}
        mood={reveal.data ? moodFor(reveal.data.persona.baselineEmotion) : "neutral"}
        speaking={false}
        className="h-12 w-9"
      />
      <div className="min-w-0 flex-1">
        <h2 id="patient-reveal-title" className="font-medium">
          {open ? `Behind the case: ${session.patientName}` : `Who was ${session.patientName}?`}
        </h2>
        <p className="text-sm text-muted-foreground">
          {open
            ? `${session.age} years / ${sexLabel(session.sex)}, revealed below`
            : "See the diagnosis, the history and the persona."}
        </p>
      </div>
      <Button
        variant={open ? "outline" : "default"}
        size="sm"
        data-testid="patient-reveal-toggle"
        aria-expanded={open}
        aria-controls="patient-reveal-details"
        onClick={() => onOpenChange(!open)}
      >
        {open ? <EyeOffIcon data-icon="inline-start" /> : <EyeIcon data-icon="inline-start" />}
        {open ? "Hide" : "Reveal patient"}
      </Button>
    </section>
  );
}

/**
 * The revealed case: diagnosis first, then the history, then how the patient
 * was played. Fetched only when shown; the backend serves it for ended
 * sessions only. Scrolls itself into view when it appears.
 */
export function PatientRevealDetails({ sessionId }: { sessionId: string }) {
  const reveal = useQuery(sessionRevealQuery(sessionId));
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  return (
    <section
      ref={ref}
      id="patient-reveal-details"
      data-testid="patient-reveal-details"
      aria-label="Revealed case"
      className="feedback-section rounded-xl bg-card p-4 ring-1 ring-foreground/10"
    >
      {reveal.isPending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircleIcon className="size-4 animate-spin" aria-hidden />
          Loading the case.
        </p>
      ) : reveal.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{reveal.error.message}</AlertDescription>
        </Alert>
      ) : (
        <RevealBody reveal={reveal.data} />
      )}
    </section>
  );
}

function RevealBody({ reveal }: { reveal: SessionReveal }) {
  const { record, persona, concernsAttachment } = reveal;

  return (
    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-4" data-testid="patient-reveal-case">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">Diagnosis</p>
          <p className="font-heading text-xl font-semibold" data-testid="patient-reveal-diagnosis">
            {record.diagnosis}
          </p>
          <div className="flex flex-wrap gap-1 pt-1">
            <Badge variant="outline">{record.complexity} complexity</Badge>
            {record.topics.map((topic) => (
              <Badge key={topic} variant="secondary">
                {topic}
              </Badge>
            ))}
          </div>
        </div>
        <Fact label="Chief complaint">{record.chiefComplaint}</Fact>
        <Fact label="History of present illness">{record.historyOfPresentIllness}</Fact>
        <div className="grid gap-4 sm:grid-cols-2">
          <ListFact label="Pre-existing conditions" items={record.preExistingConditions} />
          <ListFact label="Medication" items={record.medication} />
          <ListFact label="Allergies" items={record.allergies} />
          <ListFact label="Family history" items={record.familyHistory} />
          <ListFact label="Social history" items={record.socialHistory} />
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-lg bg-muted/40 p-4" data-testid="patient-reveal-persona">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">How the patient was played</p>
          <div className="flex flex-wrap gap-1">
            {persona.personalityTraits.map((trait) => (
              <Badge key={trait} variant="secondary">
                {trait}
              </Badge>
            ))}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Term label="Mood">{persona.baselineEmotion}</Term>
          <Term label="Talkativeness">{persona.talkativeness}</Term>
          <Term label="Health literacy">{persona.healthLiteracy}</Term>
          <Term label="Speech style">{persona.speechStyle}</Term>
        </dl>
        <ListFact label="Concerns to explore" items={persona.concerns} />
        {concernsAttachment ? <Fact label="Worry in this session">{concernsAttachment}</Fact> : null}
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p>{children}</p>
    </div>
  );
}

function ListFact({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-0.5 text-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      {items.length === 0 ? (
        <p className="text-muted-foreground">None</p>
      ) : (
        <ul className="flex list-disc flex-col gap-0.5 pl-4">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
