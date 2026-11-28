import type { SessionDevInfo } from "@app/shared";
import { cn } from "cn";
import { ChevronRightIcon, WrenchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export interface DevPanelProps {
  dev: SessionDevInfo;
  className?: string;
}

/**
 * Hidden persona and record data, shown only when the backend runs with
 * DEV_MODE=1. It spoils the case and exists for tuning the patient AI.
 */
export function DevPanel({ dev, className }: DevPanelProps) {
  const { persona, record } = dev;

  return (
    <details
      data-testid="dev-panel"
      className={cn(
        "group rounded-lg border border-dashed border-amber-500/60 bg-amber-50/60 text-sm dark:bg-amber-950/20",
        className,
      )}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 font-medium select-none">
        <ChevronRightIcon
          className="size-4 transition-transform group-open:rotate-90"
          aria-hidden
        />
        <WrenchIcon className="size-4 text-amber-600" aria-hidden />
        Dev mode: persona and case
        <span className="ml-auto truncate text-xs font-normal text-muted-foreground">
          {persona.baselineEmotion} / {record.diagnosis}
        </span>
      </summary>

      <div className="grid max-h-[45dvh] gap-4 overflow-y-auto border-t border-dashed border-amber-500/40 p-3 md:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Persona {persona.id}
          </h3>
          <div className="flex flex-wrap gap-1">
            {persona.personalityTraits.map((trait) => (
              <Badge key={trait} variant="secondary">
                {trait}
              </Badge>
            ))}
          </div>
          <dl className="grid gap-1.5">
            <Field label="Baseline emotion">{persona.baselineEmotion}</Field>
            <Field label="Talkativeness">{persona.talkativeness}</Field>
            <Field label="Health literacy">{persona.healthLiteracy}</Field>
            <Field label="Speech style">{persona.speechStyle}</Field>
            <Field label="Voice">{dev.voice}</Field>
            <Field label="Concerns">
              <List items={persona.concerns} />
            </Field>
            <Field label="Concerns attachment">{dev.concernsAttachment}</Field>
          </dl>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Record {record.id}
          </h3>
          <dl className="grid gap-1.5">
            <Field label="Diagnosis">
              <span className="font-medium">{record.diagnosis}</span>
            </Field>
            <Field label="Complexity">
              {record.complexity} / expected {record.expectedDurationMinutes} min / hard limit{" "}
              {record.hardLimitMinutes} min
            </Field>
            <Field label="Chief complaint">{record.chiefComplaint}</Field>
            <Field label="History of present illness">{record.historyOfPresentIllness}</Field>
            <Field label="Pre-existing conditions">
              <List items={record.preExistingConditions} />
            </Field>
            <Field label="Medication">
              <List items={record.medication} />
            </Field>
            <Field label="Allergies">
              <List items={record.allergies} />
            </Field>
            <Field label="Family history">
              <List items={record.familyHistory} />
            </Field>
            <Field label="Social history">
              <List items={record.socialHistory} />
            </Field>
            <Field label="Topics">
              <List items={record.topics} />
            </Field>
            <Field label="Checklist">
              <ul className="list-disc pl-4">
                {record.checklist.map((item) => (
                  <li key={item.id}>
                    <span className="text-muted-foreground">{item.category}:</span> {item.finding}
                  </li>
                ))}
              </ul>
            </Field>
          </dl>
        </section>
      </div>
    </details>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="leading-snug break-words">{children}</dd>
    </div>
  );
}

function List({ items }: { items: string[] }) {
  if (items.length === 0) {
    return <span className="text-muted-foreground">none</span>;
  }

  return (
    <ul className="list-disc pl-4">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
