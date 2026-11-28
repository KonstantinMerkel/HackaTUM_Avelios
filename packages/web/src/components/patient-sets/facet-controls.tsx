import type { PatientSetFacetValue } from "@app/shared";
import { SearchIcon, XIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface FacetSectionProps {
  title: string;
  hint: string;
  selectedCount: number;
  onClear: () => void;
  testId: string;
  children: ReactNode;
}

/**
 * One filter group. The header states what the group does and, once something
 * is picked, how much is picked and how to undo it in one click.
 */
export function FacetSection({
  title,
  hint,
  selectedCount,
  onClear,
  testId,
  children,
}: FacetSectionProps) {
  return (
    <section className="flex flex-col gap-2" data-testid={testId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium">{title}</h3>
          {selectedCount > 0 ? (
            <Badge variant="secondary">{selectedCount} selected</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">any</span>
          )}
        </div>
        {selectedCount > 0 ? (
          <Button variant="ghost" size="sm" onClick={onClear} className="h-auto px-2 py-1 text-xs">
            Clear
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

interface OptionProps {
  option: PatientSetFacetValue;
  checked: boolean;
  onToggle: () => void;
}

function FacetCheckbox({ option, checked, onToggle }: OptionProps) {
  const empty = option.count === 0;

  return (
    <Label
      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-normal hover:bg-muted ${
        empty ? "opacity-50" : ""
      }`}
    >
      <Checkbox checked={checked} onCheckedChange={onToggle} disabled={empty && !checked} />
      <span className="flex-1 truncate">{option.value}</span>
      <span className="text-xs tabular-nums text-muted-foreground">{option.count}</span>
    </Label>
  );
}

interface PickerProps {
  options: PatientSetFacetValue[];
  selected: string[];
  onToggle: (value: string) => void;
}

/**
 * Picker for the long, free-text topic list. Selections stay visible as chips
 * even while a search hides the rest, and the list scrolls instead of pushing
 * the rest of the form off screen.
 */
export function TopicPicker({ options, selected, onToggle }: PickerProps) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();

  const visible = useMemo(
    () => (query ? options.filter((option) => option.value.toLowerCase().includes(query)) : options),
    [options, query],
  );

  return (
    <div className="flex flex-col gap-2">
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {selected.map((value) => (
            <Badge key={value} variant="secondary" className="gap-1 pr-1">
              {value}
              <button
                type="button"
                onClick={() => onToggle(value)}
                aria-label={`Remove ${value}`}
                className="rounded-sm hover:bg-background/60"
              >
                <XIcon className="size-3" aria-hidden />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={`Search ${options.length} topics`}
          aria-label="Search topics"
          data-testid="topic-search"
          className="pl-8"
        />
      </div>

      {visible.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted-foreground">No topic matches "{search}".</p>
      ) : (
        <div className="max-h-60 overflow-y-auto rounded-md border p-1">
          <div className="grid gap-x-2 sm:grid-cols-2">
            {visible.map((option) => (
              <FacetCheckbox
                key={option.value}
                option={option}
                checked={selected.includes(option.value)}
                onToggle={() => onToggle(option.value)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Short fixed lists are easier to scan as pills than as a column of boxes. */
export function PillPicker({ options, selected, onToggle }: PickerProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = selected.includes(option.value);

        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active ? "default" : "outline"}
            aria-pressed={active}
            disabled={option.count === 0 && !active}
            onClick={() => onToggle(option.value)}
          >
            {option.value}
            <span className={`ml-1.5 text-xs tabular-nums ${active ? "opacity-80" : "text-muted-foreground"}`}>
              {option.count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

/** Medium fixed list: a tidy two-column grid of labelled boxes. */
export function CheckboxGrid({ options, selected, onToggle }: PickerProps) {
  return (
    <div className="grid gap-x-2 rounded-md border p-1 sm:grid-cols-2">
      {options.map((option) => (
        <FacetCheckbox
          key={option.value}
          option={option}
          checked={selected.includes(option.value)}
          onToggle={() => onToggle(option.value)}
        />
      ))}
    </div>
  );
}
