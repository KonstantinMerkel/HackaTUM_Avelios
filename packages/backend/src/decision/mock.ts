import type {
  ChoiceAnswer,
  DecisionAnswers,
  DecisionClient,
  DecisionQuestion,
  DecideOptions,
  NoulAnswer,
  ScoreAnswer,
} from "./client.js";

export type DecisionMockAnswer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

/**
 * A mock handler sees the whole request and returns answers for the question
 * ids it wants to handle. Unanswered ids fall back to a generic answer.
 */
export type DecisionMockHandler = (
  state: unknown,
  questions: Record<string, DecisionQuestion>,
) => Partial<Record<string, DecisionMockAnswer>> | undefined;

const handlers: DecisionMockHandler[] = [];

/** Registers a handler. Returns a function that removes it again. */
export function registerDecisionMockHandler(handler: DecisionMockHandler): () => void {
  handlers.push(handler);

  return () => {
    const index = handlers.indexOf(handler);

    if (index !== -1) {
      handlers.splice(index, 1);
    }
  };
}

export function resetDecisionMockHandlers(): void {
  handlers.length = 0;
}

function fallbackAnswer(question: DecisionQuestion): DecisionMockAnswer {
  switch (question.type) {
    case "noul":
      return { type: "noul", noul: 0 };

    case "choice": {
      const options = Object.keys(question.criteria);
      const first = options[0] ?? "";
      const probabilities: Record<string, number> = {};

      for (const option of options) {
        probabilities[option] = option === first ? 1 : 0;
      }

      return { type: "choice", choice: first, probabilities, confidence: 1 };
    }

    case "score": {
      const legend: Record<string, string> = {};
      const probabilities: Record<string, number> = {};

      question.criteria.forEach((level, index) => {
        const key = String(index);
        legend[key] = level;
        probabilities[key] = index === 0 ? 1 : 0;
      });

      return { type: "score", score: 0, legend, probabilities, confidence: 1 };
    }
  }
}

function matchesQuestion(answer: DecisionMockAnswer, question: DecisionQuestion): boolean {
  return answer.type === question.type;
}

class MockDecider implements DecisionClient {
  readonly provider = "mock" as const;

  async decide<Q extends Record<string, DecisionQuestion>>(
    state: unknown,
    questions: Q,
    _opts?: DecideOptions,
  ): Promise<DecisionAnswers<Q>> {
    const answers: Record<string, DecisionMockAnswer> = {};
    // Newest handler first; for each id the first defined answer wins.
    const ordered = [...handlers].reverse();

    for (const handler of ordered) {
      const output = handler(state, questions);

      if (!output) {
        continue;
      }

      for (const [id, answer] of Object.entries(output)) {
        const question = questions[id];

        if (!question || !answer || id in answers) {
          continue;
        }

        if (matchesQuestion(answer, question)) {
          answers[id] = answer;
        }
      }
    }

    for (const [id, question] of Object.entries(questions)) {
      if (!(id in answers)) {
        answers[id] = fallbackAnswer(question);
      }
    }

    return answers as DecisionAnswers<Q>;
  }
}

export function createMockDecider(): DecisionClient {
  return new MockDecider();
}
