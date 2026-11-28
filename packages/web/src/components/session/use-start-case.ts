import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { createDraft } from "./queries";

/** Selects a fresh case and opens its briefing; the session starts there. */
export function useStartCase() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: createDraft,
    onSuccess: async (draft) => {
      await navigate({
        to: "/case/$draftId",
        params: { draftId: draft.id },
      });
    },
  });
}
