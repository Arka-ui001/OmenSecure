import { useEffect, useRef, useState } from 'react';

/**
 * Lightweight IntersectionObserver hook for one-shot scroll reveals.
 * Uses double-rAF on initial-visible elements so CSS transitions always play cleanly.
 */
export function useReveal(options = {}) {
  const { threshold = 0.12, rootMargin = '0px 0px -60px 0px' } = options;
  const ref = useRef(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (revealed) return;
    const el = ref.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    let rafId1 = 0;
    let rafId2 = 0;

    // Wait two animation frames if already inside viewport on mount so opacity:0 paints first
    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.92) {
      rafId1 = requestAnimationFrame(() => {
        rafId2 = requestAnimationFrame(() => setRevealed(true));
      });
      return () => {
        cancelAnimationFrame(rafId1);
        cancelAnimationFrame(rafId2);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight * 0.92) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold, rootMargin }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [revealed, threshold, rootMargin]);

  return [ref, revealed];
}
