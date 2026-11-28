import { useRef, type ReactNode } from "react";

const SWIPE_DISTANCE = 40;

export interface SlideRevealProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shown by default. */
  front: ReactNode;
  /** Slides in over the front, in the same space. */
  back: ReactNode;
  /**
   * "both" (default) sizes the slot to the taller panel. "front" sizes it to
   * the front only and centres the back vertically, so rows keep their height;
   * the back may use the slot's own padding.
   */
  fit?: "both" | "front";
  className?: string;
}

/**
 * Two panels in one slot: the back slides in from the right over the front.
 * Toggle it with a button inside either panel, or swipe left to open and right
 * to close on touch screens. The hidden panel is inert, so it cannot take
 * focus, and the slide is instant with reduced motion.
 */
export function SlideReveal({ open, onOpenChange, front, back, fit = "both", className }: SlideRevealProps) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  return (
    <div
      className={`relative overflow-hidden ${className ?? ""}`}
      onPointerDown={(event) => {
        start.current = { x: event.clientX, y: event.clientY };
        swiped.current = false;
      }}
      onPointerUp={(event) => {
        const origin = start.current;
        start.current = null;
        if (!origin) {
          return;
        }
        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;
        // Only clearly horizontal gestures count, so vertical scrolling is untouched.
        if (Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) {
          swiped.current = true;
          onOpenChange(dx < 0);
        }
      }}
      onClickCapture={(event) => {
        // A swipe that ends on a link must not also follow it.
        if (swiped.current) {
          event.preventDefault();
          event.stopPropagation();
          swiped.current = false;
        }
      }}
    >
      <div
        className="flex w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        style={{ transform: open ? "translateX(-50%)" : "translateX(0)" }}
      >
        <div className="w-1/2 min-w-0" inert={open}>
          {front}
        </div>
        {fit === "front" ? (
          <div className="relative w-1/2 min-w-0" inert={!open}>
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2">{back}</div>
          </div>
        ) : (
          <div className="w-1/2 min-w-0" inert={!open}>
            {back}
          </div>
        )}
      </div>
    </div>
  );
}
