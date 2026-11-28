import { SESSION_SCORE_WEIGHTS, computeSessionScore, sessionScoreParts } from "@app/shared";
import { describe, expect, it } from "vitest";

const metrics = (...scores: (number | null)[]) => scores.map((score) => ({ score }));
const checklist = (covered: number, total: number) =>
  Array.from({ length: total }, (_, index) => ({ covered: index < covered }));

describe("computeSessionScore", () => {
  it("weights skills 40%, checklist coverage 30% and diagnosis 30%", () => {
    expect(SESSION_SCORE_WEIGHTS).toEqual({ skills: 0.4, coverage: 0.3, diagnosis: 0.3 });

    // skills (null ignored) 70, coverage 3/4 = 75, correct = 100
    const score = computeSessionScore({
      metrics: metrics(null, 60, 80, 70, 70),
      checklist: checklist(3, 4),
      diagnosis: { match: "correct" },
    });

    expect(score).toEqual({
      total: 0.4 * 70 + 0.3 * 75 + 0.3 * 100, // 80.5
      outcome: "correct",
      skills: 70,
      coverage: 75,
      diagnosis: 100,
      clinical: 87.5,
    });
  });

  it("counts a missing diagnosis like an incorrect one", () => {
    const base = { metrics: metrics(80), checklist: checklist(2, 2) };
    const missing = computeSessionScore({ ...base, diagnosis: null });
    const incorrect = computeSessionScore({ ...base, diagnosis: { match: "incorrect" } });

    expect(missing.outcome).toBe("missing");
    expect(incorrect.outcome).toBe("incorrect");
    expect(missing.total).toBe(incorrect.total);
    expect(missing.total).toBe(62); // 0.4*80 + 0.3*100 + 0
  });

  it("gives partial diagnoses half the diagnosis points", () => {
    const score = computeSessionScore({ metrics: metrics(), checklist: [], diagnosis: { match: "partial" } });
    // No skills and no checklist: only the diagnosis part remains.
    expect(score.total).toBe(50);
    expect(score.skills).toBeNull();
    expect(score.coverage).toBeNull();
  });

  it("splits the total into points per part that add up", () => {
    const score = computeSessionScore({
      metrics: metrics(60, 80),
      checklist: checklist(2, 11),
      diagnosis: null,
    });
    const parts = sessionScoreParts(score);

    expect(parts.map((part) => [part.key, part.max])).toEqual([
      ["skills", 40],
      ["coverage", 30],
      ["diagnosis", 30],
    ]);
    expect(parts.find((part) => part.key === "diagnosis")?.points).toBe(0);
    // 2 of 11 findings -> 18.2% of 30 points
    expect(parts.find((part) => part.key === "coverage")?.points).toBe(5.5);
    expect(parts.find((part) => part.key === "skills")?.points).toBe(28);
    const sum = parts.reduce((total, part) => total + part.points, 0);
    expect(Math.abs(sum - score.total)).toBeLessThanOrEqual(0.1);
  });

  it("scales the remaining parts up when one does not apply", () => {
    // No checklist: skills and diagnosis share 100 points as 40:30.
    const parts = sessionScoreParts(
      computeSessionScore({ metrics: metrics(50), checklist: [], diagnosis: { match: "correct" } }),
    );
    expect(parts.map((part) => [part.key, part.max])).toEqual([
      ["skills", 57.1],
      ["diagnosis", 42.9],
    ]);
  });
});
