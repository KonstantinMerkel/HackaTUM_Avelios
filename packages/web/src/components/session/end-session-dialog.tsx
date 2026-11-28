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
import type { EndSessionInput } from "./queries";

export interface EndSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: EndSessionInput) => void;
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
  const [nextSteps, setNextSteps] = useState("");

  useEffect(() => {
    if (open) {
      setDiagnosis("");
      setNextSteps("");
    }
  }, [open]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const suspected = diagnosis.trim();
    const steps = nextSteps.trim();
    onSubmit({
      ...(suspected.length > 0 ? { suspectedDiagnosis: suspected } : {}),
      ...(steps.length > 0 ? { nextSteps: steps } : {}),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>End the conversation?</DialogTitle>
          <DialogDescription>
            Ending the conversation closes the session and starts the evaluation. Your diagnosis
            and next steps are worth 30 of 100 points together; an empty field scores 0.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="suspected-diagnosis" className="text-sm font-medium">
              Suspected diagnosis
            </label>
            <Textarea
              id="suspected-diagnosis"
              data-testid="suspected-diagnosis"
              value={diagnosis}
              onChange={(event) => setDiagnosis(event.target.value)}
              placeholder="For example: acute myocardial infarction"
              disabled={isSubmitting}
              rows={2}
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="next-steps" className="text-sm font-medium">
              Next steps
            </label>
            <Textarea
              id="next-steps"
              data-testid="next-steps"
              value={nextSteps}
              onChange={(event) => setNextSteps(event.target.value)}
              placeholder="For example: ECG, troponin, chest X-ray"
              disabled={isSubmitting}
              rows={2}
            />
            <p className="text-xs text-muted-foreground">
              Investigations or treatment you would start. Targeted steps score best; unneeded
              tests cost points.
            </p>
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
