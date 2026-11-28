import {
  INVESTIGATION_GROUP_LABELS,
  INVESTIGATION_GROUPS,
  INVESTIGATIONS,
  type InvestigationDefinition,
  type OrderedInvestigation,
} from "@app/shared";
import { cn } from "cn";
import { CheckIcon, CircleAlertIcon, FlaskConicalIcon, LoaderCircleIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export interface InvestigationOverlayProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fills the search, for example from `/test trop`. */
  initialQuery?: string;
  ordered: OrderedInvestigation[];
  /** Time left until the hard limit, already including earlier penalties. */
  remainingMs: number;
  onOrder: (testId: string) => Promise<OrderedInvestigation>;
}

const MINUTE_MS = 60_000;

function matches(test: InvestigationDefinition, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return true;
  }

  const haystack = [test.id, test.name, INVESTIGATION_GROUP_LABELS[test.group], ...test.keywords]
    .join(" ")
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

/**
 * Searchable test catalogue. A test whose cost does not fit into the
 * remaining time is greyed out and cannot be ordered; an ordered test shows
 * its result again without a second charge.
 */
export function InvestigationOverlay({
  open,
  onOpenChange,
  initialQuery = "",
  ordered,
  remainingMs,
  onOrder,
}: InvestigationOverlayProps) {
  const [query, setQuery] = useState(initialQuery);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [shown, setShown] = useState<OrderedInvestigation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setShown(null);
      setError(null);
      setPendingId(null);
    }
  }, [open, initialQuery]);

  const orderedById = useMemo(
    () => new Map(ordered.map((entry) => [entry.testId, entry])),
    [ordered],
  );
  const visible = useMemo(() => INVESTIGATIONS.filter((test) => matches(test, query)), [query]);

  const fits = (test: InvestigationDefinition) => test.costMinutes * MINUTE_MS < remainingMs;

  async function pick(test: InvestigationDefinition) {
    const done = orderedById.get(test.id);

    if (done) {
      setShown(done);
      setError(null);
      return;
    }

    if (pendingId || !fits(test)) {
      return;
    }

    setPendingId(test.id);
    setError(null);

    try {
      setShown(await onOrder(test.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The test could not be ordered.");
    } finally {
      setPendingId(null);
    }
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    const first = visible.find((test) => orderedById.has(test.id) || fits(test));

    if (first) {
      void pick(first);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="investigation-overlay"
        className="flex max-h-[85dvh] flex-col sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FlaskConicalIcon className="size-4" aria-hidden />
            Order a test
          </DialogTitle>
          <DialogDescription>
            Each test adds its time to the clock. Tests that do not fit into the{" "}
            {Math.max(0, Math.floor(remainingMs / MINUTE_MS))} min left are greyed out.
          </DialogDescription>
        </DialogHeader>

        <Input
          ref={searchRef}
          data-testid="investigation-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Search, e.g. ECG, troponin, chest X-ray"
          aria-label="Search tests"
          autoComplete="off"
        />

        {shown ? (
          <div data-testid="investigation-result" className="investigation-result">
            <p className="text-xs font-medium text-muted-foreground">{shown.name}</p>
            <p className="text-sm leading-relaxed">{shown.result}</p>
          </div>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {visible.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No test matches.</p>
          ) : null}

          {INVESTIGATION_GROUPS.map((group) => {
            const tests = visible.filter((test) => test.group === group);

            if (tests.length === 0) {
              return null;
            }

            return (
              <section key={group} className="mb-3">
                <h3 className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {INVESTIGATION_GROUP_LABELS[group]}
                </h3>
                <ul className="flex flex-col gap-1">
                  {tests.map((test) => {
                    const done = orderedById.has(test.id);
                    const disabled = !done && (!fits(test) || pendingId !== null);

                    return (
                      <li key={test.id}>
                        <button
                          type="button"
                          data-testid="investigation-option"
                          data-investigation={test.id}
                          data-ordered={done ? "true" : undefined}
                          disabled={disabled}
                          onClick={() => void pick(test)}
                          title={!done && !fits(test) ? "Not enough time left for this test" : undefined}
                          className={cn(
                            "investigation-option flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm",
                            "hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
                            done && "bg-muted/60",
                          )}
                        >
                          <span>{test.name}</span>
                          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
                            {pendingId === test.id ? (
                              <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden />
                            ) : done ? (
                              <>
                                <CheckIcon className="size-3.5" aria-hidden />
                                Done
                              </>
                            ) : (
                              `+${test.costMinutes} min`
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Compact list of ordered tests and their results. */
export function InvestigationResults({
  investigations,
  className,
}: {
  investigations: OrderedInvestigation[];
  className?: string;
}) {
  if (investigations.length === 0) {
    return null;
  }

  return (
    <div data-testid="investigation-results" className={cn("investigation-results", className)}>
      <p className="mb-1 text-xs font-medium text-muted-foreground">Test results</p>
      <ul className="flex flex-col gap-1.5">
        {investigations.map((entry) => (
          <li key={entry.id} className="text-sm leading-snug">
            <span className="font-medium">{entry.name}:</span> {entry.result}
          </li>
        ))}
      </ul>
    </div>
  );
}
