import type { OrderedInvestigation } from "@app/shared";
import { NotebookPenIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatClock } from "./time";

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

const addedKey = (sessionId: string) => `student-notes-tests:${sessionId}`;

/** Ids of ordered tests already written into the notes, so each is added once. */
function readAdded(sessionId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(addedKey(sessionId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function writeAdded(sessionId: string, ids: Set<string>) {
  try {
    window.localStorage.setItem(addedKey(sessionId), JSON.stringify([...ids]));
  } catch {
    // Without storage a reload may add a result again; the notes stay usable.
  }
}

export function investigationNoteLine(investigation: OrderedInvestigation): string {
  return `[${formatClock(investigation.orderedAtMs)}] ${investigation.name}: ${investigation.result}`;
}

export interface StudentNotesProps {
  sessionId: string;
  /** Ordered tests; each new result is appended to the notes once. */
  investigations?: OrderedInvestigation[];
  className?: string;
}

/**
 * A private scratch pad for the student during a voice consultation. The notes
 * stay in this browser for the whole session (reloads included); they are never
 * sent to the backend, the patient or the evaluation. Test results are pushed
 * in as ordinary lines, so the student can edit or delete them; a deleted
 * result is not added again.
 */
export function StudentNotes({ sessionId, investigations = [], className }: StudentNotesProps) {
  const id = useId();
  const [notes, setNotes] = useState(() => readNotes(sessionId));
  const notesRef = useRef(notes);
  notesRef.current = notes;

  useEffect(() => {
    setNotes(readNotes(sessionId));
  }, [sessionId]);

  useEffect(() => {
    const added = readAdded(sessionId);
    const fresh = investigations.filter((entry) => !added.has(entry.id));

    if (fresh.length === 0) {
      return;
    }

    const current = notesRef.current;
    const lines = fresh.map(investigationNoteLine).join("\n");
    const next = current.trim().length === 0 ? lines : `${current.replace(/\s+$/, "")}\n${lines}`;

    for (const entry of fresh) {
      added.add(entry.id);
    }

    writeAdded(sessionId, added);
    writeNotes(sessionId, next);
    setNotes(next);
  }, [investigations, sessionId]);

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
        Only you see these notes. Test results are added here automatically. They are kept in
        this browser for this patient.
      </p>
    </div>
  );
}
