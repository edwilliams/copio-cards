/**
 * Passive Service Worker update controller for Copio Cards.
 *
 * The Service Worker runs cache-only after install and does NOT call
 * skipWaiting() automatically. When a newer sw.js finishes installing
 * in the background, this module reveals the passive "Update" button.
 * Clicking it posts { type: 'SKIP_WAITING' } to the waiting worker and
 * reloads once the new worker takes control.
 */
export async function initServiceWorkerUpdate({
  swUrl = 'sw.js',
  buttonEl = null,
  navigatorObj = typeof navigator !== 'undefined' ? navigator : null,
  locationObj = typeof window !== 'undefined' ? window.location : null,
  isDev = undefined,
} = {}) {
  const devMode =
    typeof isDev === 'boolean'
      ? isDev
      : Boolean(locationObj && locationObj.hostname === 'localhost');

  if (devMode || !navigatorObj || !('serviceWorker' in navigatorObj)) {
    return null;
  }

  const sw = navigatorObj.serviceWorker;
  const hadController = Boolean(sw.controller);
  let refreshing = false;
  let waitingWorker = null;

  const applyUpdate = () => {
    if (!waitingWorker) return false;
    if (buttonEl) {
      buttonEl.disabled = true;
    }
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    return true;
  };

  if (buttonEl) {
    buttonEl.addEventListener('click', applyUpdate);
  }

  const showUpdateAvailable = (worker) => {
    waitingWorker = worker;
    if (buttonEl) {
      buttonEl.hidden = false;
      buttonEl.disabled = false;
    }
  };

  sw.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    if (locationObj && typeof locationObj.reload === 'function') {
      locationObj.reload();
    }
  });

  try {
    const registration = await sw.register(swUrl);

    if (registration.waiting) {
      showUpdateAvailable(registration.waiting);
    }

    registration.addEventListener('updatefound', () => {
      const installingWorker = registration.installing;
      if (!installingWorker) return;

      installingWorker.addEventListener('statechange', () => {
        if (installingWorker.state === 'installed' && sw.controller) {
          showUpdateAvailable(installingWorker);
        }
      });
    });

    return { registration, applyUpdate };
  } catch (err) {
    console.warn('[SW] Registration failed:', err);
    return null;
  }
}
