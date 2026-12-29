import { type RefObject, useEffect } from "react";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Drives the fixed top scroll-progress bar and subtle hero parallax CSS variable
 * without triggering React re-renders during scroll.
 */
export function useScrollProgress(barRef: RefObject<HTMLDivElement | null>, enabled: boolean): void {
  useEffect(() => {
    const bar = barRef.current;
    if (!enabled) {
      if (bar) bar.style.transform = "scaleX(0)";
      document.documentElement.style.setProperty("--sv-scroll-y", "0");
      return;
    }

    let raf = 0;
    const reduced = prefersReducedMotion();

    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      if (bar) {
        bar.style.transform = `scaleX(${progress})`;
      }
      if (!reduced) {
        doc.style.setProperty("--sv-scroll-y", String(Math.min(window.scrollY, 640)));
      }
    };

    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.documentElement.style.setProperty("--sv-scroll-y", "0");
    };
  }, [barRef, enabled]);
}

/**
 * Reveals `[data-reveal]` descendants with a smooth compositor fade/translate as they
 * enter the viewport. Respects `prefers-reduced-motion` and reveals immediately if
 * `IntersectionObserver` is unavailable.
 */
export function useScrollReveal(containerRef: RefObject<HTMLElement | null>, depsKey: unknown): void {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (nodes.length === 0) return;

    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      for (const node of nodes) node.classList.add("is-visible");
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" },
    );

    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        node.classList.add("is-visible");
      } else {
        observer.observe(node);
      }
    }

    return () => observer.disconnect();
  }, [containerRef, depsKey]);
}
