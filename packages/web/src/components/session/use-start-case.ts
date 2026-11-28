import type { SessionMode } from "@app/shared";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { startSession } from "./queries";

/** Starts a fresh case in the chosen mode and opens its briefing. */
export function useStartCase() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: (mode?: SessionMode) => startSession(mode ?? "text"),
    onSuccess: async (session) => {
      await navigate({
        to: "/session/$sessionId",
        params: { sessionId: session.id },
      });
    },
  });
}
