import { describe, expect, it } from "vitest";
import { demeanourFromEmotion } from "./demeanour.js";

describe("demeanourFromEmotion", () => {
  it("maps worried vocabulary", () => {
    for (const text of [
      "anxious",
      "worried about the result",
      "nervous",
      "scared of hospitals",
      "fearful",
      "frightened",
      "terrified",
      "panicky",
      "panicked",
      "concerned",
      "apprehensive",
    ]) {
      expect(demeanourFromEmotion(text), text).toBe("worried");
    }
  });

  it("maps pain vocabulary", () => {
    for (const text of [
      "in pain",
      "hurting badly",
      "agony",
      "distressed",
      "suffering",
    ]) {
      expect(demeanourFromEmotion(text), text).toBe("inPain");
    }
  });

  it("maps anger vocabulary", () => {
    for (const text of [
      "angry",
      "irritated",
      "annoyed",
      "frustrated",
      "hostile",
      "impatient",
    ]) {
      expect(demeanourFromEmotion(text), text).toBe("angry");
    }
  });

  it("prefers pain when the text names both", () => {
    expect(demeanourFromEmotion("anxious and in pain")).toBe("inPain");
  });

  it("prefers anger over worry when the text names both", () => {
    expect(demeanourFromEmotion("irritated and anxious")).toBe("angry");
    expect(demeanourFromEmotion("hostile and scared")).toBe("angry");
  });

  it("prefers pain over anger", () => {
    expect(demeanourFromEmotion("angry and suffering")).toBe("inPain");
  });

  it("falls back to neutral", () => {
    for (const text of ["calm", "cheerful", "matter of fact", ""]) {
      expect(demeanourFromEmotion(text), text).toBe("neutral");
    }
  });
});
