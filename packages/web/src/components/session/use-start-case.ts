import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { startSession } from "./queries";

/** Starts a fresh case and opens its briefing. */
export function useStartCase() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: startSession,
    onSuccess: async (session) => {
      await navigate({
        to: "/session/$sessionId",
        params: { sessionId: session.id },
      });
    },
  });
}
