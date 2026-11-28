import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import {
  choice,
  DecisionError,
  getDecider,
  noul,
  registerDecisionMockHandler,
  resetDecider,
  resetDecisionMockHandlers,
  score,
  type AnswerFor,
  type ChoiceAnswer,
  type ChoiceQuestion,
  type DecisionAnswers,
  type NoulAnswer,
  type NoulQuestion,
  type ScoreAnswer,
  type ScoreQuestion,
} from "./index.js";
import { createJevDecider } from "./jev.js";
import { createMockDecider } from "./mock.js";

const ENV_KEYS = ["TYPESAFE_API_KEY", "TYPESAFE_BASE_URL", "JEV_MODEL", "DECISION_MOCK"] as const;

const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }

  resetDecider();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  resetDecider();
  resetDecisionMockHandlers();
});

describe("question helpers", () => {
  it("builds the documented question shapes", () => {
    expect(noul("Is this billing?")).toEqual({
      type: "noul",
      instructions: "Is this billing?",
    });

    expect(noul("Is this billing?", { true: "billing", false: "support" })).toEqual({
      type: "noul",
      instructions: "Is this billing?",
      criteria: { true: "billing", false: "support" },
    });

    expect(choice("What is the tone?", { calm: null, angry: "Hostile" })).toEqual({
      type: "choice",
      instructions: "What is the tone?",
      criteria: { calm: null, angry: "Hostile" },
    });

    expect(score("How urgent?", ["low", "high"])).toEqual({
      type: "score",
      instructions: "How urgent?",
      criteria: ["low", "high"],
    });
  });

  it("maps question types to their answers", () => {
    expectTypeOf<AnswerFor<NoulQuestion>>().toEqualTypeOf<NoulAnswer>();
    expectTypeOf<AnswerFor<ChoiceQuestion<"calm" | "angry">>>().toEqualTypeOf<
      ChoiceAnswer<"calm" | "angry">
    >();
    expectTypeOf<AnswerFor<ScoreQuestion>>().toEqualTypeOf<ScoreAnswer>();

    const questions = {
      billing: noul("Is this billing?"),
      tone: choice("What is the tone?", { calm: null, angry: "Hostile" }),
      urgency: score("How urgent?", ["low", "high"]),
    };

    expectTypeOf<DecisionAnswers<typeof questions>>().toEqualTypeOf<{
      billing: NoulAnswer;
      tone: ChoiceAnswer<"calm" | "angry">;
      urgency: ScoreAnswer;
    }>();
  });
});

describe("mock decider", () => {
  it("prefers the newest handler, then older handlers, then the fallback", async () => {
    registerDecisionMockHandler(() => ({
      billing: { type: "noul", noul: 0.25 },
      tone: {
        type: "choice",
        choice: "calm",
        probabilities: { calm: 0.8, angry: 0.2 },
        confidence: 0.8,
      },
    }));

    const unregister = registerDecisionMockHandler(() => ({
      billing: { type: "noul", noul: 0.9 },
    }));

    const decider = createMockDecider();
    const questions = {
      billing: noul("Is this billing?"),
      tone: choice("What is the tone?", { calm: null, angry: "Hostile" }),
      urgency: score("How urgent?", ["low", "medium", "high"]),
    };

    const answers = await decider.decide({ message: "hello" }, questions);

    expectTypeOf(answers.billing).toEqualTypeOf<NoulAnswer>();
    expectTypeOf(answers.tone.choice).toEqualTypeOf<"calm" | "angry">();

    expect(answers.billing.noul).toBe(0.9);
    expect(answers.tone.choice).toBe("calm");
    expect(answers.urgency).toEqual({
      type: "score",
      score: 0,
      legend: { "0": "low", "1": "medium", "2": "high" },
      probabilities: { "0": 1, "1": 0, "2": 0 },
      confidence: 1,
    });

    unregister();

    const withoutNewest = await decider.decide({ message: "hello" }, questions);
    expect(withoutNewest.billing.noul).toBe(0.25);
  });

  it("falls back to deterministic answers without handlers", async () => {
    const decider = createMockDecider();
    const answers = await decider.decide(
      "state",
      {
        billing: noul("Is this billing?"),
        tone: choice("What is the tone?", { calm: null, angry: "Hostile" }),
      },
      { signal: new AbortController().signal },
    );

    expect(answers.billing).toEqual({ type: "noul", noul: 0 });
    expect(answers.tone).toEqual({
      type: "choice",
      choice: "calm",
      probabilities: { calm: 1, angry: 0 },
      confidence: 1,
    });
  });
});

describe("getDecider", () => {
  it("uses the mock when DECISION_MOCK=1 even with a key", () => {
    process.env.TYPESAFE_API_KEY = "key";
    process.env.DECISION_MOCK = "1";
    resetDecider();

    expect(getDecider()?.provider).toBe("mock");
  });

  it("uses Jev when TYPESAFE_API_KEY is set", () => {
    process.env.TYPESAFE_API_KEY = "key";

    expect(getDecider()?.provider).toBe("jev");
  });

  it("returns null without configuration", () => {
    expect(getDecider()).toBeNull();
  });

  it("caches the resolved client until reset", () => {
    const first = getDecider();
    const second = getDecider();

    expect(first).toBe(second);

    resetDecider();
    expect(getDecider()).toBeNull();
  });
});

interface RecordedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

interface TestServer {
  url: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
}

async function startServer(
  responder: (request: RecordedRequest, response: ServerResponse) => void,
): Promise<TestServer> {
  const requests: RecordedRequest[] = [];

  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      const recorded: RecordedRequest = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body,
      };
      requests.push(recorded);
      responder(recorded, response);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (address === null || typeof address === "string") {
    throw new Error("test server did not bind a TCP port");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

const successBody = {
  model: "jev-test",
  answers: {
    billing: { type: "noul", noul: 0.93 },
    tone: {
      type: "choice",
      choice: "calm",
      probabilities: { angry: 0.05, calm: 0.9, excited: 0.05 },
      confidence: 0.9,
    },
    urgency: {
      type: "score",
      score: 1.5,
      legend: { "0": "low", "1": "medium", "2": "high" },
      probabilities: { "0": 0.1, "1": 0.3, "2": 0.6 },
      confidence: 0.7,
    },
  },
  usage: { input_tokens: 120, output_tokens: 12 },
};

const questions = {
  billing: noul("Is this billing?"),
  tone: choice("What is the tone?", {
    calm: "Neutral or polite",
    angry: "Hostile",
    excited: "Enthusiastic",
  }),
  urgency: score("How urgent?", ["low", "medium", "high"]),
};

describe("Jev decider", () => {
  it("posts the request and returns typed answers", async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, successBody);
    });

    try {
      const decider = createJevDecider({
        apiKey: "secret-key",
        baseUrl: server.url,
        model: "jev-test",
      });

      const answers = await decider.decide({ message: "hello" }, questions);

      expect(decider.provider).toBe("jev");
      expect(answers.billing.noul).toBeCloseTo(0.93);
      expect(answers.tone.choice).toBe("calm");
      expect(answers.urgency.score).toBeCloseTo(1.5);

      expect(server.requests).toHaveLength(1);
      const request = server.requests[0]!;

      expect(request.method).toBe("POST");
      expect(request.url).toBe("/v1/systemone");
      expect(request.headers.authorization).toBe("Bearer secret-key");
      expect(request.headers["content-type"]).toBe("application/json");
      expect(request.headers["typesafe-danger-zone-long-context"]).toBeUndefined();

      expect(JSON.parse(request.body)).toEqual({
        model: "jev-test",
        state: { message: "hello" },
        questions,
      });
    } finally {
      await server.close();
    }
  });

  it("opts into long context for large requests", async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, {
        model: "jev-test",
        answers: { billing: { type: "noul", noul: 0.9 } },
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url });
      await decider.decide({ transcript: "x".repeat(25_000) }, {
        billing: noul("Is this billing?"),
      });

      const request = server.requests[0]!;
      expect(request.headers["typesafe-danger-zone-long-context"]).toBe("true");
    } finally {
      await server.close();
    }
  });

  it("retries once on 429 and honours Retry-After", async () => {
    const server = await startServer((_request, response) => {
      if (server.requests.length === 1) {
        response.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
        response.end(JSON.stringify({ detail: "rate limited" }));
        return;
      }

      sendJson(response, 200, successBody);
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url });
      const answers = await decider.decide({ message: "hello" }, questions);

      expect(answers.billing.noul).toBeCloseTo(0.93);
      expect(server.requests).toHaveLength(2);
    } finally {
      await server.close();
    }
  });

  it("rejects answers that do not match the questions", async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, {
        model: "jev-test",
        answers: {
          tone: {
            type: "choice",
            choice: "unknown",
            probabilities: { calm: 1, angry: 0 },
            confidence: 0.9,
          },
        },
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url });
      const pending = decider.decide(
        { message: "hello" },
        { tone: choice("What is the tone?", { calm: null, angry: "Hostile" }) },
      );

      await expect(pending).rejects.toBeInstanceOf(DecisionError);
      await expect(pending).rejects.toThrow(/unknown choice "unknown"/);
    } finally {
      await server.close();
    }
  });

  it("reports HTTP errors with status and body excerpt", async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 401, { detail: "invalid api key" });
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url });
      const pending = decider.decide({ message: "hello" }, { billing: noul("Is this billing?") });

      await expect(pending).rejects.toBeInstanceOf(DecisionError);
      await expect(pending).rejects.toThrow(/401/);
      await expect(pending).rejects.toThrow(/invalid api key/);
    } finally {
      await server.close();
    }
  });

  it("times out when the server never answers", async () => {
    const server = await startServer(() => {
      // Deliberately never respond.
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url, timeoutMs: 60 });
      const pending = decider.decide({ message: "hello" }, { billing: noul("Is this billing?") });

      await expect(pending).rejects.toBeInstanceOf(DecisionError);
      await expect(pending).rejects.toThrow(/timed out/);
    } finally {
      await server.close();
    }
  });

  it("validates questions before sending", async () => {
    const server = await startServer((_request, response) => {
      sendJson(response, 200, successBody);
    });

    try {
      const decider = createJevDecider({ apiKey: "key", baseUrl: server.url });

      await expect(
        decider.decide({}, { urgency: score("How urgent?", ["only level"]) }),
      ).rejects.toThrow(/2 to 10 levels/);

      await expect(
        decider.decide({}, { tone: choice("What is the tone?", { calm: null }) }),
      ).rejects.toThrow(/at least 2 options/);

      expect(server.requests).toHaveLength(0);
    } finally {
      await server.close();
    }
  });

  it("requires an API key", async () => {
    const decider = createJevDecider();

    await expect(
      decider.decide({}, { billing: noul("Is this billing?") }),
    ).rejects.toThrow(/TYPESAFE_API_KEY/);
  });
});
