/**
 * Registers the service worker after the page has loaded (so it never competes with the
 * first paint) and reports when a newer build has taken over, so the user can reload for it.
 */
export function registerServiceWorker(onUpdate: (message: string) => void): void {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          // Only a replacement counts as an update; the first install has nothing to reload for.
          const hadController = navigator.serviceWorker.controller !== null;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated' && hadController) {
              onUpdate('A new version of Convert is ready. Reload the page to use it.');
            }
          });
        });
      })
      .catch(() => undefined);
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
