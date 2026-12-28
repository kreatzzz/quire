// How a sheet moves after it has opened: it glides to its new size when its content changes,
// and turns into the next sheet when one replaces another. See "Motion" in DESIGN.md.
import { useLayoutEffect, useRef } from "react";
import { MOVE, reduced, SPRING } from "../ui/motion";

interface Layout {
  width: number;
  height: number;
  parts: Map<HTMLElement, { top: number; height: number }>;
}

// The parts are the content's children; a [data-parts] group counts as its own children.
function measure(body: HTMLElement): Layout {
  const parts: Layout["parts"] = new Map();
  for (const el of body.querySelectorAll<HTMLElement>(":scope > :not([data-parts]), :scope > [data-parts] > *")) parts.set(el, { top: el.offsetTop, height: el.offsetHeight });
  return { width: body.offsetWidth, height: body.offsetHeight, parts };
}

export const fadeIn = (el: Element, delay = 0) => el.animate({ opacity: [0, 1] }, { duration: 220, delay, easing: SPRING, fill: "backwards" });

// The sheet that is being removed in the current commit, if any.
let leaving: { form: HTMLElement; layout: Layout } | null = null;

export function useSheetMotion() {
  const form = useRef<HTMLFormElement>(null);
  const last = useRef<Layout | null>(null);
  const resizing = useRef<Animation | null>(null);

  // After every render: what changed place or size since the last one?
  useLayoutEffect(() => {
    const el = form.current!;
    const body = el.firstElementChild as HTMLElement;
    const next = measure(body);
    const old = last.current;
    last.current = next;

    // Size is the one exception to "only transform and opacity": the content keeps its own
    // size throughout, so only the glass around it is laid out again.
    const resize = (from: { width: number; height: number }) => {
      if (reduced() || (from.width === next.width && from.height === next.height)) return;
      resizing.current?.cancel();
      const size = (s: { width: number; height: number }) => ({ width: `${s.width}px`, height: `${s.height}px` });
      resizing.current = el.animate([size(from), size(next)], MOVE);
    };

    if (!old) {
      if (!leaving) return; // opens by itself: animate-rise does it
      const scrim = el.parentElement!;
      const was = leaving.form.parentElement;
      const ghost = leaving.form.firstElementChild as HTMLElement;
      if (was) was.dataset.leaving = ""; // motion.ts leaves it alone
      scrim.style.animation = el.style.animation = "none";
      resize(leaving.layout);
      fadeIn(body, 60);
      ghost.inert = true;
      ghost.ariaHidden = "true";
      Object.assign(ghost.style, { position: "absolute", top: "0", left: "50%", translate: "-50%" });
      el.append(ghost);
      void ghost.animate({ opacity: [1, 0] }, { duration: 150, easing: SPRING, fill: "forwards" }).finished.finally(() => ghost.remove());
      return;
    }

    // Mid-glide, start from the size on screen.
    if (old.width !== next.width || old.height !== next.height) resize(resizing.current?.playState === "running" ? { width: el.offsetWidth, height: el.offsetHeight } : old);
    for (const [part, to] of next.parts) {
      const from = old.parts.get(part);
      if (!from) {
        fadeIn(part);
        continue;
      }
      if (reduced()) continue;
      if (from.top !== to.top) {
        const y = new DOMMatrix(getComputedStyle(part).transform).m42;
        part.animate({ transform: [`translateY(${from.top + y - to.top}px)`, "translateY(0)"] }, MOVE);
      }
      if (from.height < to.height) {
        const round = getComputedStyle(part).borderRadius;
        part.animate({ clipPath: [`inset(0 0 ${to.height - from.height}px 0 round ${round})`, `inset(0 0 0 0 round ${round})`] }, MOVE);
      }
    }
  });

  useLayoutEffect(() => {
    const el = form.current!;
    return () => {
      // Runs while the sheet is still on the page; a sheet that takes its place reads this.
      leaving = { form: el, layout: { width: el.offsetWidth, height: el.offsetHeight, parts: new Map() } };
      queueMicrotask(() => (leaving = null));
    };
  }, []);

  return form;
}
