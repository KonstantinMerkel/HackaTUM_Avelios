import { z } from "zod";
import { FeedbackSchema } from "./feedback.js";
import { SessionRevealSchema, SessionViewSchema, UtteranceSchema } from "./session.js";

/**
 * The token minted for a finished session. There are no accounts, so the token
 * itself is the credential: anyone holding the link may read that one session's
 * feedback, and nothing else.
 */
export const ShareSessionResponseSchema = z.object({
  token: z.string(),
});
export type ShareSessionResponse = z.infer<typeof ShareSessionResponseSchema>;

/**
 * Everything the shared feedback page renders, in one payload. It is
 * self-contained on purpose: a viewer holds a token, not a session id, so the
 * page never calls the owner's session routes. The case is revealed here
 * because the session is over and the feedback already discusses it.
 */
export const SharedSessionSchema = z.object({
  session: SessionViewSchema,
  utterances: z.array(UtteranceSchema),
  feedback: FeedbackSchema,
  reveal: SessionRevealSchema,
});
export type SharedSession = z.infer<typeof SharedSessionSchema>;
