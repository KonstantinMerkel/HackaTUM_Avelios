import type { Sex } from "@app/shared";
import { useEffect, useMemo, useRef } from "react";
import { MOUTHS, type Mood, buildPatientSvg, pickAppearance } from "./patient-figure";

export interface PatientAvatarProps {
  age: number;
  sex: Sex;
  /** Current facial expression. */
  mood?: Mood;
  /** True while the patient's reply is being streamed; the mouth moves then. */
  speaking: boolean;
  /** Overrides the default size (h-44 w-[8.5rem]). */
  className?: string;
}

interface MouthShape {
  d: string;
  fill: string;
}

/** Sets the mouth and its clip path inside the rendered figure. */
function applyMouth(root: HTMLElement, shape: MouthShape) {
  const mouth = root.querySelector("#patient-mouth");
  const clip = root.querySelector("#patient-clip-mouth-shape");
  mouth?.setAttribute("d", shape.d);
  mouth?.setAttribute("fill", shape.fill);
  clip?.setAttribute("d", shape.d);
}

/**
 * Figure of the simulated patient, shown above the conversation. Age and sex
 * come from the medical record. While `speaking` is true the mouth opens and
 * closes; otherwise it rests in the shape of the current mood. The figure
 * blinks on its own.
 */
export function PatientAvatar({
  age,
  sex,
  mood = "neutral",
  speaking,
  className = "h-44 w-[8.5rem]",
}: PatientAvatarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svg = useMemo(
    () => buildPatientSvg(pickAppearance(age, sex), mood),
    [age, sex, mood],
  );

  // Mouth: animate while speaking, otherwise rest in the mood shape. Re-runs
  // with `svg` because a re-render replaces the figure's markup.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) {
      return;
    }

    if (!speaking) {
      applyMouth(root, MOUTHS[mood]);
      return;
    }

    const timer = window.setInterval(() => {
      const r = Math.random();
      const shape = r < 0.45 ? MOUTHS.open : r < 0.8 ? MOUTHS.talkSmall : MOUTHS[mood];
      applyMouth(root, shape);
    }, 120);

    return () => {
      window.clearInterval(timer);
      applyMouth(root, MOUTHS[mood]);
    };
  }, [speaking, mood, svg]);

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

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Patient, ${age} years${speaking ? ", speaking" : ""}`}
      className={`patient-avatar ${className} shrink-0 [&_svg]:block [&_svg]:h-full [&_svg]:w-full`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
