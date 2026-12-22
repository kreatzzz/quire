// Shared motion values and the exit animation. See "Motion" in DESIGN.md.
export const SPRING = "cubic-bezier(0.32, 0.72, 0, 1)";
export const MOVE = { duration: 300, easing: SPRING };

export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const scrolling = (): ScrollBehavior => (reduced() ? "auto" : "smooth");

const LEAVING = "[data-leaving]";

// Floating surfaces fade away instead of vanishing. React has already let go of
// a removed node, so it goes back where it was, inert, until its fade ends. The
// observer runs before the next paint, so nothing flickers.
export function animateExits() {
  // Detached nodes forget their scroll positions.
  const scrolled = new WeakMap<Element, number>();
  document.addEventListener("scroll", (e) => e.target instanceof Element && scrolled.set(e.target, e.target.scrollTop), { capture: true, passive: true });

  new MutationObserver((records) => {
    for (const { target, removedNodes } of records)
      for (const el of removedNodes) {
        if (!(el instanceof HTMLElement) || el.isConnected || !target.isConnected) continue;
        const scrim = el.matches(".scrim");
        if ((!scrim && !el.matches(".animate-rise")) || el.matches(LEAVING)) continue;
        leave(el, scrim ? el.querySelector<HTMLElement>(".animate-rise") : el, target, scrolled);
      }
  }).observe(document.body, { childList: true, subtree: true });
}

function leave(el: HTMLElement, surface: HTMLElement | null, parent: Node, scrolled: WeakMap<Element, number>) {
  el.dataset.leaving = "";
  el.inert = true;
  el.ariaHidden = "true";
  parent.appendChild(el);
  for (const c of el.querySelectorAll(".overflow-y-auto, .overflow-auto")) c.scrollTop = scrolled.get(c) ?? 0;
  const timing: KeyframeAnimationOptions = { duration: 150, easing: SPRING, fill: "forwards" };
  if (surface) surface.animate({ opacity: 0, ...(reduced() ? {} : { transform: "translateY(4px) scale(0.97)" }) }, timing);
  // Fading the scrim's colour, not its opacity, keeps the sheet's glass intact.
  const fade = el === surface ? surface.getAnimations().at(-1)! : el.animate({ backgroundColor: "transparent" }, timing);
  void fade.finished.finally(() => el.remove());
}
