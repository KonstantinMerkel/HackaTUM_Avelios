import { CircleAlertIcon, LoaderCircleIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export interface EndSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (suspectedDiagnosis?: string) => void;
  isSubmitting: boolean;
  error: Error | null;
}

export function EndSessionDialog({
  open,
  onOpenChange,
  onSubmit,
  isSubmitting,
  error,
}: EndSessionDialogProps) {
  const [diagnosis, setDiagnosis] = useState("");

  useEffect(() => {
    if (open) {
      setDiagnosis("");
    }
  }, [open]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const value = diagnosis.trim();
    onSubmit(value.length > 0 ? value : undefined);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>End the conversation?</DialogTitle>
          <DialogDescription>
            Ending the conversation closes the session and starts the evaluation of your history
            taking. You can add a suspected diagnosis or a short summary first.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="suspected-diagnosis" className="text-sm font-medium">
              Suspected diagnosis or summary
              <span className="ml-1 font-normal text-muted-foreground">(optional)</span>
            </label>
            <Textarea
              id="suspected-diagnosis"
              data-testid="suspected-diagnosis"
              value={diagnosis}
              onChange={(event) => setDiagnosis(event.target.value)}
              placeholder="For example: acute myocardial infarction"
              disabled={isSubmitting}
              rows={3}
            />
          </div>

          {error ? (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{error.message}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Keep talking
            </Button>
            <Button data-testid="submit-end" type="submit" disabled={isSubmitting}>
              {isSubmitting ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
              End and see feedback
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
