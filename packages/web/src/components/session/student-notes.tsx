import { NotebookPenIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const storageKey = (sessionId: string) => `student-notes:${sessionId}`;

function readNotes(sessionId: string): string {
  try {
    return window.localStorage.getItem(storageKey(sessionId)) ?? "";
  } catch {
    return "";
  }
}

function writeNotes(sessionId: string, notes: string) {
  try {
    if (notes) {
      window.localStorage.setItem(storageKey(sessionId), notes);
    } else {
      window.localStorage.removeItem(storageKey(sessionId));
    }
  } catch {
    // Storage can be unavailable (private window); the notes then last until the page closes.
  }
}

export interface StudentNotesProps {
  sessionId: string;
  className?: string;
}

/**
 * A private scratch pad for the student during a voice consultation. The notes
 * stay in this browser for the whole session (reloads included); they are never
 * sent to the backend, the patient or the evaluation.
 */
export function StudentNotes({ sessionId, className }: StudentNotesProps) {
  const id = useId();
  const [notes, setNotes] = useState(() => readNotes(sessionId));

  useEffect(() => {
    setNotes(readNotes(sessionId));
  }, [sessionId]);

  return (
    <div data-testid="student-notes" className={cn("flex min-h-0 flex-col gap-2", className)}>
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">
        <NotebookPenIcon className="size-4 text-muted-foreground" aria-hidden />
        Notes
      </label>
      <Textarea
        id={id}
        data-testid="student-notes-input"
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
          writeNotes(sessionId, event.target.value);
        }}
        placeholder="Jot down findings, timings, ideas for the diagnosis..."
        className="min-h-40 flex-1 resize-none text-sm"
      />
      <p className="text-xs text-muted-foreground">
        Only you see these notes. They are kept in this browser for this patient.
      </p>
    </div>
  );
}
