import { SESSION_SCORE_WEIGHTS, computeSessionScore, sessionScoreParts } from "@app/shared";
import { describe, expect, it } from "vitest";

const metrics = (...scores: (number | null)[]) => scores.map((score) => ({ score }));
const checklist = (covered: number, total: number) =>
  Array.from({ length: total }, (_, index) => ({ covered: index < covered }));

describe("computeSessionScore", () => {
  it("weights communication 40%, checklist 30%, diagnosis 15% and next steps 15%", () => {
    expect(SESSION_SCORE_WEIGHTS).toEqual({ skills: 0.4, coverage: 0.3, diagnosis: 0.15, nextSteps: 0.15 });

    // communication (null ignored) 70, coverage 3/4 = 75, correct diagnosis 100,
    // next steps correct (50) and partly complete (25) = 75
    const score = computeSessionScore({
      metrics: metrics(null, 60, 80, 70, 70),
      checklist: checklist(3, 4),
      diagnosis: { match: "correct" },
      nextSteps: { correctness: "correct", completeness: "partial" },
    });

    expect(score).toEqual({
      total: 76.8, // 0.4*70 + 0.3*75 + 0.15*100 + 0.15*75 = 76.75, stored to one decimal
      outcome: "correct",
      skills: 70,
      coverage: 75,
      diagnosis: 100,
      nextSteps: 75,
      decision: 87.5,
      decisionLevel: "good",
      clinical: 81.3, // (0.3*75 + 0.15*100 + 0.15*75) / 0.6 = 81.25
    });
  });

  it("scores empty next steps as 0 and a missing diagnosis like an incorrect one", () => {
    const base = { metrics: metrics(80), checklist: checklist(2, 2) };
    const missing = computeSessionScore({ ...base, diagnosis: null, nextSteps: null });
    const incorrect = computeSessionScore({ ...base, diagnosis: { match: "incorrect" } });

    expect(missing.outcome).toBe("missing");
    expect(missing.nextSteps).toBe(0);
    expect(missing.total).toBe(incorrect.total);
    expect(missing.total).toBe(62); // 0.4*80 + 0.3*100 + 0 + 0
    expect(missing.decisionLevel).toBe("poor");
  });

  it("gives a shotgun list of tests at most half of the next-steps value", () => {
    const shotgun = computeSessionScore({
      metrics: metrics(),
      checklist: [],
      diagnosis: null,
      nextSteps: { correctness: "incorrect", completeness: "complete" },
    });
    expect(shotgun.nextSteps).toBe(50);
  });

  it("colours the decision by diagnosis and next steps together", () => {
    const level = (match: "correct" | "partial" | "incorrect", steps: "complete" | "incomplete") =>
      computeSessionScore({
        metrics: metrics(50),
        checklist: [],
        diagnosis: { match },
        nextSteps: { correctness: "correct", completeness: steps },
      }).decisionLevel;

    expect(level("correct", "complete")).toBe("good"); // (100 + 100) / 2 = 100
    // Correct diagnosis but next steps only half right: (100 + 50) / 2 = 75, not green.
    expect(level("correct", "incomplete")).toBe("mixed");
    expect(level("partial", "incomplete")).toBe("mixed"); // (50 + 50) / 2 = 50
    expect(level("incorrect", "incomplete")).toBe("mixed"); // (0 + 50) / 2 = 25
    expect(
      computeSessionScore({ metrics: metrics(50), checklist: [], diagnosis: { match: "incorrect" } }).decisionLevel,
    ).toBe("poor"); // (0 + 0) / 2 = 0
  });

  it("splits the total into points per part that add up, with the decision halved", () => {
    const score = computeSessionScore({
      metrics: metrics(60, 80),
      checklist: checklist(2, 11),
      diagnosis: { match: "correct" },
      nextSteps: null,
    });
    const parts = sessionScoreParts(score);

    expect(parts.map((part) => [part.key, part.max])).toEqual([
      ["skills", 40],
      ["coverage", 30],
      ["decision", 30],
    ]);
    const decision = parts.find((part) => part.key === "decision");
    expect(decision?.points).toBe(15);
    expect(decision?.halves).toEqual([
      { key: "diagnosis", label: "Diagnosis", points: 15, max: 15 },
      { key: "nextSteps", label: "Next steps", points: 0, max: 15 },
    ]);
    // 2 of 11 findings -> 18.2% of 30 points
    expect(parts.find((part) => part.key === "coverage")?.points).toBe(5.5);
    expect(parts.find((part) => part.key === "skills")?.points).toBe(28);
    const sum = parts.reduce((total, part) => total + part.points, 0);
    expect(Math.abs(sum - score.total)).toBeLessThanOrEqual(0.1);
  });

  it("scales the remaining parts up when the checklist does not apply", () => {
    // No checklist: communication and the decision share 100 points as 40:30.
    const parts = sessionScoreParts(
      computeSessionScore({ metrics: metrics(50), checklist: [], diagnosis: { match: "correct" } }),
    );
    expect(parts.map((part) => [part.key, part.max])).toEqual([
      ["skills", 57.1],
      ["decision", 42.9],
    ]);
  });
});
