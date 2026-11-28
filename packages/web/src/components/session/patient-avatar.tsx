import type { Sex } from "@app/shared";
import { useEffect, useMemo, useRef } from "react";
import { MOUTHS, type Mood, buildPatientSvg, pickAppearance } from "./patient-figure";

export interface PatientAvatarProps {
  age: number;
  sex: Sex;
  /**
   * Stable appearance seed. Callers pass `${patientName}|${age}|${sex}`, which
   * is identical for the draft and the session. It must never contain medical
   * facts, because the face would then leak the case.
   */
  seed: string;
  /** Facial expression, usually the view's `demeanour`. */
  mood?: Mood;
  /** True while the patient's reply is being streamed or spoken. */
  speaking: boolean;
  /** True while the student talks; the patient then looks straight ahead. */
  listening?: boolean;
  /**
   * Reads the current patient output level (0..1), typically the RMS of the
   * remote audio. It is sampled in a requestAnimationFrame loop so audio-rate
   * changes never re-render React. Without it the mouth animates randomly
   * while speaking, which is what text mode uses.
   */
  getLevel?: () => number;
  /** Overrides the default size (h-44 w-[8.5rem]). */
  className?: string;
}

/** The one seed shape used by every caller: name, age and sex only. */
export function patientAvatarSeed(patientName: string, age: number, sex: Sex): string {
  return `${patientName}|${age}|${sex}`;
}

interface MouthShape {
  d: string;
  fill: string;
  /** Shows the figure's bared-teeth group; absent for talking shapes. */
  teeth?: boolean;
}

const LOOK_RANGE_X = 2.1;
const LOOK_RANGE_Y = 1.1;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Sets the mouth, its clip path and the in-pain teeth inside the figure. */
function applyMouth(root: HTMLElement, shape: MouthShape) {
  const mouth = root.querySelector("#patient-mouth");
  const clip = root.querySelector("#patient-clip-mouth-shape");
  const teeth = root.querySelector<SVGGElement>("#patient-teeth");
  mouth?.setAttribute("d", shape.d);
  mouth?.setAttribute("fill", shape.fill);
  clip?.setAttribute("d", shape.d);

  if (teeth) {
    teeth.style.display = shape.teeth ? "" : "none";
  }
}

/** Level thresholds for the three speaking mouth shapes. */
function mouthForLevel(level: number, mood: Mood): MouthShape {
  if (level < 0.02) {
    return MOUTHS[mood];
  }

  if (level < 0.07) {
    return MOUTHS.talkSmall;
  }

  return MOUTHS.open;
}

/**
 * Figure of the simulated patient, shown on the briefing, in the conversation
 * and in the voice screen. Age and sex come from the medical record, the face
 * from the stable seed, and the expression from `mood`. While `speaking` is
 * true the mouth follows the measured audio level when a `getLevel` source is
 * given, and otherwise opens and closes at random. The figure blinks, glances
 * around while idle, breathes slowly and nods a little with the voice.
 */
export function PatientAvatar({
  age,
  sex,
  seed,
  mood = "neutral",
  speaking,
  listening = false,
  getLevel,
  className = "h-44 w-[8.5rem]",
}: PatientAvatarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const svg = useMemo(
    () => buildPatientSvg(pickAppearance(age, sex, seed), mood),
    [age, sex, seed, mood],
  );

  // Mouth: follow the level while speaking, otherwise rest in the mood shape.
  // Re-runs with `svg` because a re-render replaces the figure's markup.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) {
      return;
    }

    const rest = () => applyMouth(root, MOUTHS[mood]);

    if (!speaking) {
      rest();
      return;
    }

    if (prefersReducedMotion()) {
      applyMouth(root, MOUTHS.talkSmall);
      return rest;
    }

    if (!getLevel) {
      const timer = window.setInterval(() => {
        const r = Math.random();
        const shape = r < 0.45 ? MOUTHS.open : r < 0.8 ? MOUTHS.talkSmall : MOUTHS[mood];
        applyMouth(root, shape);
      }, 120);

      return () => {
        window.clearInterval(timer);
        rest();
      };
    }

    let frame = 0;
    let level = 0;
    let current: MouthShape | null = null;

    const tick = () => {
      const next = Math.max(0, Math.min(1, getLevel() || 0));
      // Fast attack, slower release keeps the mouth from chattering.
      level = next > level ? next : level * 0.8 + next * 0.2;
      const shape = mouthForLevel(level, mood);

      if (!current || current.d !== shape.d || current.teeth !== shape.teeth) {
        current = shape;
        applyMouth(root, shape);
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(frame);
      rest();
    };
  }, [speaking, mood, getLevel, svg]);

  // Gaze: small saccades around the centre while idle. The pupils are their
  // own groups, so this transform composes with the blink on #patient-eyes.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) {
      return;
    }

    const look = (x: number, y: number) => {
      for (const pupil of root.querySelectorAll<SVGGElement>("[id^='patient-pupil-']")) {
        pupil.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
      }
    };

    look(0, 0);

    if (listening || prefersReducedMotion()) {
      return () => look(0, 0);
    }

    let cancelled = false;
    let timer = 0;

    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) {
          return;
        }

        look(
          (Math.random() - 0.5) * 2 * LOOK_RANGE_X,
          (Math.random() - 0.5) * 2 * LOOK_RANGE_Y,
        );

        timer = window.setTimeout(() => {
          if (cancelled) {
            return;
          }

          look(0, 0);
          schedule();
        }, 500 + Math.random() * 900);
      }, 1800 + Math.random() * 2600);
    };

    schedule();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      look(0, 0);
    };
  }, [listening, svg]);

  // Idle life: a slow breathing sway plus a tiny nod with the voice level.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }

    if (prefersReducedMotion()) {
      frame.style.transform = "";
      return;
    }

    let raf = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const sway = Math.sin(t * 0.85) * 1.2;
      const tilt = Math.sin(t * 0.42) * 0.32;
      const level = speaking && getLevel ? Math.max(0, Math.min(1, getLevel())) : 0;
      const nod = -level * 2.2;
      frame.style.transform = `translateY(${(sway + nod).toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      frame.style.transform = "";
    };
  }, [speaking, getLevel, svg]);

  // Blink at random intervals.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    const schedule = () => {
      timer = window.setTimeout(() => {
        const eyes = containerRef.current?.querySelector<SVGGElement>("#patient-eyes");
        if (eyes) {
          eyes.style.transform = "scaleY(0.1)";
          window.setTimeout(() => {
            eyes.style.transform = "scaleY(1)";
          }, 110);
        }
        if (!cancelled) {
          schedule();
        }
      }, 2500 + Math.random() * 2500);
    };

    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const state = [speaking ? "speaking" : "", listening ? "listening" : ""]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Patient, ${age} years${state ? `, ${state}` : ""}`}
      className={`patient-avatar ${className} shrink-0`}
      data-speaking={speaking ? "true" : "false"}
    >
      <div
        key={mood}
        ref={frameRef}
        className="patient-avatar-frame h-full w-full [&_svg]:block [&_svg]:h-full [&_svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}
