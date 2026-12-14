import { useEffect, type RefObject } from 'react';

/**
 * While `ref` is pinned to the viewport bottom (`position: sticky; bottom: 0`), the page reserves
 * its height as `scroll-padding-bottom`, so the browser never scrolls a focused field under it
 * (WCAG 2.4.11). On wide screens, where it is a sidebar, nothing is reserved. Pass `mounted` when
 * the element renders later than the component.
 */
export function useStickyBottomClearance(ref: RefObject<HTMLElement | null>, mounted = true): void {
  useEffect(() => {
    const element = ref.current;
    if (!mounted || !element || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const update = () => {
      const pinned = getComputedStyle(element).bottom === '0px';
      root.style.scrollPaddingBottom = pinned ? `${element.offsetHeight}px` : '';
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      root.style.scrollPaddingBottom = '';
    };
  }, [ref, mounted]);
}
