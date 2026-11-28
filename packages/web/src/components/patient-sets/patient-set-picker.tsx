import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { patientSetsQuery } from "./queries";

/** Sentinel for the unscoped draw, since a Select value cannot be empty. */
export const ALL_PATIENTS = "all";

interface PatientSetPickerProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * Chooses which patient set the next case is drawn from. The student picks the
 * scope, never the case: the scheduler still decides which record and persona
 * inside that scope comes next.
 */
export function PatientSetPicker({ value, onChange, disabled }: PatientSetPickerProps) {
  const sets = useQuery(patientSetsQuery);
  const options = sets.data ?? [];

  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        data-testid="patient-set-select"
        className="w-[260px] data-[size=default]:h-9"
      >
        <SelectValue placeholder="All patients" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_PATIENTS}>All patients</SelectItem>
        {options.map((set) => (
          <SelectItem key={set.id} value={set.id} disabled={set.matchCount === 0}>
            {set.name} ({set.matchCount})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
