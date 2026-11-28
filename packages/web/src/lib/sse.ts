import { SessionStreamEventSchema, type SessionStreamEvent } from "@app/shared";

export interface StreamSessionMessageOptions {
  sessionId: string;
  text: string;
  signal?: AbortSignal;
  /** Empty for same-origin requests, otherwise e.g. "http://localhost:3000". */
  baseUrl?: string;
}

/**
 * Consumes the POST SSE stream of a patient reply. `hc` does not expose a typed
 * streaming body, so this helper owns the fetch and validates every event
 * against the shared SessionStreamEvent schema.
 */
export async function* streamSessionMessage({
  sessionId,
  text,
  signal,
  baseUrl = "",
}: StreamSessionMessageOptions): AsyncIterable<SessionStreamEvent> {
  const response = await fetch(
    `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({ text }),
      signal,
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Session stream failed with ${response.status}${detail ? `: ${detail}` : ""}`,
    );
  }

  if (!response.body) {
    throw new Error("Session stream returned no body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";

      for (const frame of frames) {
        const event = parseFrame(frame);

        if (!event) {
          continue;
        }

        yield event;

        if (event.event === "done" || event.event === "error") {
          return;
        }
      }
    }

    buffer += decoder.decode();
    const event = parseFrame(buffer);

    if (event) {
      yield event;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function parseFrame(frame: string): SessionStreamEvent | undefined {
  let eventName: string | undefined;
  const dataLines: string[] = [];

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (!eventName || dataLines.length === 0) {
    return undefined;
  }

  let payload: unknown;

  try {
    payload = JSON.parse(dataLines.join("\n"));
  } catch {
    throw new Error(`Session stream sent invalid JSON for event '${eventName}'`);
  }

  const parsed = SessionStreamEventSchema.safeParse({
    event: eventName,
    ...(typeof payload === "object" && payload !== null ? payload : {}),
  });

  if (!parsed.success) {
    throw new Error(`Session stream sent an unexpected '${eventName}' event`);
  }

  return parsed.data;
}
