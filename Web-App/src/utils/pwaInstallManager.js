import { useState, useEffect } from 'react';

let deferredInstallPrompt = null;
let isAppInstalled = false;
let initialized = false;
const listeners = new Set();

function checkIsStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.matchMedia?.('(display-mode: minimal-ui)')?.matches ||
    window.navigator?.standalone === true
  );
}

function notifyAll() {
  const snapshot = getPwaInstallSnapshot();
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (_e) {}
  });
}

export function getPwaInstallSnapshot() {
  return {
    canPromptInstall: Boolean(deferredInstallPrompt),
    isInstalled: isAppInstalled || checkIsStandalone(),
  };
}

export function initPwaInstallManager() {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;
  isAppInstalled = checkIsStandalone();

  window.addEventListener('beforeinstallprompt', (event) => {
    // Tahan banner otomatis browser agar dapat dipicu oleh tombol "Install Aplikasi"
    event.preventDefault();
    deferredInstallPrompt = event;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    isAppInstalled = true;
    notifyAll();
  });

  const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
  if (mediaQuery?.addEventListener) {
    mediaQuery.addEventListener('change', (e) => {
      if (e.matches) {
        isAppInstalled = true;
        deferredInstallPrompt = null;
        notifyAll();
      }
    });
  }
}

export async function triggerPwaInstallPrompt() {
  if (!deferredInstallPrompt) {
    return { status: 'unavailable' };
  }
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  notifyAll();
  try {
    await promptEvent.prompt();
    const choiceResult = await promptEvent.userChoice;
    if (choiceResult?.outcome === 'accepted') {
      isAppInstalled = true;
      notifyAll();
      return { status: 'accepted' };
    }
    return { status: 'dismissed' };
  } catch (err) {
    console.error('PWA install prompt error:', err);
    return { status: 'error', error: err };
  }
}

export function registerPwaServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (window.location.protocol !== 'https:' && !isLocalhost) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        // Periksa pembaruan service worker secara halus
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.warn('Registrasi Service Worker PWA dilewati:', err);
      });
  });
}

export function usePwaInstall() {
  const [state, setState] = useState(() => getPwaInstallSnapshot());

  useEffect(() => {
    initPwaInstallManager();
    setState(getPwaInstallSnapshot());
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);

  return {
    ...state,
    promptInstall: triggerPwaInstallPrompt,
  };
}
