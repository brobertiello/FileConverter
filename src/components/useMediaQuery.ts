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

/** Below Tailwind's `sm` breakpoint: a phone, where wide inline sections become modals. */
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 639px)');
}
