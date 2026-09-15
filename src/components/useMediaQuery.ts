import { useSyncExternalStore } from 'react';

/** Whether a CSS media query matches right now, kept in sync as the viewport changes. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => (typeof window !== 'undefined' && window.matchMedia?.(query).matches) ?? false,
    () => false
  );
}

/** Below Tailwind's `sm` breakpoint: a phone, where rows become cards and copy says "tap". */
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 639px)');
}

/**
 * From Tailwind's `lg` breakpoint up: room for the side panel next to the queue. Below it the
 * inspector and the help open as bottom sheets instead.
 */
export function useIsWide(): boolean {
  return useMediaQuery('(min-width: 1024px)');
}
