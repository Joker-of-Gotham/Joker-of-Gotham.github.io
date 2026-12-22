import { sampleReadingPose } from "./composition";
let installed = false;
let cleanup: ((restore?: boolean) => void) | undefined;
let mountedRoot: HTMLElement | null = null;

/** The rendered camera director is the sole clock for the text composition. */
export function installObservatoryDomMotion(): void {
  if (installed) return;
  installed = true;
  const mount = () => {
    const root = document.querySelector<HTMLElement>("[data-observatory-root]");
    // DOMContentLoaded, pageshow and astro:page-load can describe the same DOM.
    // Reinitializing it would briefly reset the live composition to document flow.
    if (root && root === mountedRoot) return;
    cleanup?.();
    cleanup = undefined;
    mountedRoot = root;
    if (!root) return;
    const sections = [...root.querySelectorAll<HTMLElement>("[data-observatory-chapter]")];
    if (sections.length === 0) return;
    const frames = sections.map(section => section.querySelector<HTMLElement>(".observatory-chapter-frame"));
    const cards = frames.map(frame => frame?.querySelectorAll<HTMLElement>(".home-entries li"));
    const abort = new AbortController();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const reset = () => {
      frames.forEach((frame, index) => {
        if (!frame) return;
        frame.removeAttribute("style");
        delete frame.dataset.readingPose;
        cards[index]?.forEach(card => card.removeAttribute("style"));
        frame.inert = false;
      });
      delete root.dataset.domMotion;
    };
    const observer = new MutationObserver(() => {
      if (["static", "failed"].includes(root.dataset.renderState ?? "")) reset();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-render-state"] });
    motion.addEventListener("change", () => { if (motion.matches) reset(); }, { signal: abort.signal });
    const sync = (event: Event) => {
      if (motion.matches) return;
      const progress = (event as CustomEvent<number>).detail;
      if (root.dataset.domMotion !== "active") root.dataset.domMotion = "active";
      frames.forEach((frame, index) => {
        if (!frame) return;
        const distance = progress - index;
        const { opacity: alpha, offset } = sampleReadingPose(distance);
        if (alpha === 0 && frame.style.opacity === "0") return;
        if (alpha === 1 && frame.dataset.readingPose === "settled") return;
        frame.style.opacity = String(alpha);
        const side = index === 3 ? -1 : 1;
        frame.style.transform = offset === 0 ? 'none' : `perspective(1400px) translate3d(${offset * side * 3}rem, ${-offset * 1.8}rem, ${-Math.abs(offset) * 90}px) rotateY(${offset * side * 4}deg)`;
        frame.dataset.readingPose = offset === 0 ? 'settled' : 'transit';
        cards[index]?.forEach((card, order) => {
          card.style.transform = offset === 0 ? 'none' : `translate3d(0, ${-offset * (order + 1) * .6}rem, ${-Math.abs(offset) * (order + 1) * 14}px)`;
        });
        frame.style.visibility = alpha > 0.02 ? "visible" : "hidden";
        frame.inert = alpha < 0.5;
      });
    };
    root.addEventListener("observatory:direct", sync, { signal: abort.signal });
    cleanup = (restore = true) => {
      abort.abort();
      observer.disconnect();
      if (restore) reset();
    };
  };
  document.addEventListener("astro:page-load", mount);
  document.addEventListener("astro:after-swap", mount);
  // Keep the outgoing composition and its height stable for the transition snapshot.
  document.addEventListener("astro:before-swap", () => { cleanup?.(false); cleanup = undefined; mountedRoot = null; });
  window.addEventListener("pagehide", () => { cleanup?.(false); cleanup = undefined; mountedRoot = null; });
  window.addEventListener("pageshow", mount);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else queueMicrotask(mount);
}
