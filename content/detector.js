'use strict';

// Content script — runs in all frames (isolated world)
// Checks if the current frame is a LearnWorlds PDF viewer, then injects injected.js

(function () {
  const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];

  function matchesDomain(hostname, pattern) {
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2);
      return hostname === base || hostname.endsWith('.' + base);
    }
    return hostname === pattern || hostname.endsWith('.' + pattern);
  }

  async function isAllowedDomain(hostname) {
    const result = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
    return result.allowedDomains.some(p => matchesDomain(hostname, p));
  }

  async function injectPageScript() {
    // Idempotency guard: prevent double-injection on SPA iframe navigation
    if (document.querySelector('script[data-lw-injected]')) return;
    const scriptEl = document.createElement('script');
    scriptEl.src = chrome.runtime.getURL('content/injected.js');
    scriptEl.dataset.lwInjected = '1';
    scriptEl.onload = () => scriptEl.remove();
    (document.head || document.documentElement).appendChild(scriptEl);
  }

  function setupMessageListener() {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      if (!event.data || event.data.type !== 'lw-pdf-detected') return;

      const { url, filename } = event.data;
      if (!url) return;

      chrome.runtime.sendMessage({
        action: 'pdfDetected',
        url,
        filename,
        frameUrl: location.href,
      }).catch(err => console.warn('[LW-DL] sendMessage failed:', err.message));
    });
  }

  async function init() {
    const hostname = location.hostname;
    if (!hostname) return;

    const allowed = await isAllowedDomain(hostname);
    if (!allowed) return;

    setupMessageListener();
    await injectPageScript();
  }

  init();
})();
