import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "cn";

export interface ExpandableSectionProps {
  title: string;
  /** Short status next to the title, readable while the section is closed. */
  meta?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testId?: string;
  className?: string;
  children: ReactNode;
}

/**
 * One expandable block of the feedback and dashboard pages. Built on <details>, so the
 * content stays in the DOM while closed (deep links and checks can find it)
 * and the toggle works with keyboard and screen readers without extra code.
 */
export function ExpandableSection({
  title,
  meta,
  open,
  onOpenChange,
  testId,
  className,
  children,
}: ExpandableSectionProps) {
  return (
    <details
      data-testid={testId}
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;

        if (next !== open) {
          onOpenChange(next);
        }
      }}
      className={cn(
        "feedback-section group rounded-xl bg-card ring-1 ring-foreground/10",
        className,
      )}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2.5 select-none hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
        <span className="font-medium">{title}</span>
        {meta ? <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{meta}</span> : <span className="flex-1" />}
        <ChevronDownIcon
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <div className="border-t px-4 py-4">{children}</div>
    </details>
  );
}
