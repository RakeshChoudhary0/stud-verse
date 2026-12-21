import { useEffect, type RefObject } from 'react';
import Lenis from 'lenis';

/**
 * Attaches smooth Lenis scrolling (lerp 0.1) to a scrollable container.
 * Automatically disabled inside textareas, pre/code blocks, and when
 * prefers-reduced-motion is enabled.
 */
export function useLenisScroll(containerRef: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const el = containerRef.current;
    if (!enabled || !el || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({
      wrapper: el,
      content: el.firstElementChild instanceof HTMLElement ? el.firstElementChild : el,
      lerp: 0.1,
      smoothWheel: true,
      prevent: (node) => {
        if (!(node instanceof HTMLElement)) return false;
        return Boolean(node.closest('textarea, pre, code, [data-lenis-prevent]'));
      },
    });

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, [containerRef, enabled]);
}
