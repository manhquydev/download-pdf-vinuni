'use strict';

// Runs in page MAIN world (not isolated world) — can access window.PDFViewerApplication
// Injected by detector.js via web_accessible_resources + <script> tag

(function () {
  // Guard: prevent double-report if both webviewerloaded event and poll both fire
  let reported = false;
  let pollInterval = null;

  function extractFilename(url) {
    try {
      const base = url.split('?')[0];
      const parts = base.split('/');
      return decodeURIComponent(parts[parts.length - 1]);
    } catch {
      return 'document.pdf';
    }
  }

  function reportPDF(url) {
    if (reported) return;
    reported = true;
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    const filename = extractFilename(url);
    // Use location.origin (not '*') to avoid broadcasting JWT URL to third-party listeners
    window.postMessage({ type: 'lw-pdf-detected', url, filename }, location.origin);
  }

  function checkAlreadyLoaded() {
    const app = window.PDFViewerApplication;
    if (app && app.url) {
      reportPDF(app.url);
      return true;
    }
    return false;
  }

  function pollForPDF(maxMs) {
    const start = Date.now();
    pollInterval = setInterval(() => {
      if (checkAlreadyLoaded() || Date.now() - start > maxMs) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    }, 100);
  }

  // Official PDF.js pattern: listen for webviewerloaded, then await initializedPromise
  document.addEventListener('webviewerloaded', () => {
    const app = window.PDFViewerApplication;
    if (app && app.initializedPromise) {
      app.initializedPromise.then(() => {
        if (app.url) reportPDF(app.url);
      });
    }
  });

  // Fallback: if injected after PDF.js already loaded, poll until url is available
  if (!checkAlreadyLoaded()) {
    pollForPDF(5000);
  }
})();
