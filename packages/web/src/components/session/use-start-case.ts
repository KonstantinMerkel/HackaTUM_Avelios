import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { startSession, type StartSessionOptions } from "./queries";

/**
 * Starts a fresh case and opens its briefing. A patient set id narrows the
 * records the scheduler may draw from; the scheduler still picks the case.
 */
export function useStartCase() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: (options: StartSessionOptions = {}) => startSession(options),
    onSuccess: async (session) => {
      await navigate({
        to: "/session/$sessionId",
        params: { sessionId: session.id },
      });
    },
  });
}
