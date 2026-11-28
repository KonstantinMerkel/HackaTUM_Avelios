export type Instructions = string | Record<string, unknown> | unknown[];

export interface NoulQuestion {
  type: "noul";
  instructions: Instructions;
  criteria?: { true: string; false: string };
}

export interface ChoiceQuestion<K extends string = string> {
  type: "choice";
  instructions: Instructions;
  criteria: Record<K, string | null>;
}

export interface ScoreQuestion {
  type: "score";
  instructions: Instructions;
  criteria: string[];
}

export type DecisionQuestion = NoulQuestion | ChoiceQuestion<string> | ScoreQuestion;

export interface NoulAnswer {
  type: "noul";
  /** Probability of yes or true, from 0 to 1. */
  noul: number;
}

export interface ChoiceAnswer<K extends string = string> {
  type: "choice";
  choice: K;
  probabilities: Record<K, number>;
  confidence: number;
}

export interface ScoreAnswer {
  type: "score";
  /** Probability-weighted level index, so it may fall between levels. */
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

export type AnswerFor<Q> = Q extends NoulQuestion
  ? NoulAnswer
  : Q extends ChoiceQuestion<infer K>
    ? ChoiceAnswer<K>
    : Q extends ScoreQuestion
      ? ScoreAnswer
      : never;

export type DecisionAnswers<Q extends Record<string, DecisionQuestion>> = {
  [K in keyof Q]: AnswerFor<Q[K]>;
};

export interface DecideOptions {
  signal?: AbortSignal;
}

/**
 * The seam between feature modules and a decision model. A decision request
 * sends one state plus named typed questions and returns one typed answer per
 * question, unlike the free-text `LlmClient`.
 */
export interface DecisionClient {
  readonly provider: "jev" | "mock";

  decide<Q extends Record<string, DecisionQuestion>>(
    state: unknown,
    questions: Q,
    opts?: DecideOptions,
  ): Promise<DecisionAnswers<Q>>;
}

export function noul(
  instructions: Instructions,
  criteria?: { true: string; false: string },
): NoulQuestion {
  return criteria === undefined
    ? { type: "noul", instructions }
    : { type: "noul", instructions, criteria };
}

export function choice<K extends string>(
  instructions: Instructions,
  criteria: Record<K, string | null>,
): ChoiceQuestion<K> {
  return { type: "choice", instructions, criteria };
}

export function score(instructions: Instructions, criteria: string[]): ScoreQuestion {
  return { type: "score", instructions, criteria };
}
