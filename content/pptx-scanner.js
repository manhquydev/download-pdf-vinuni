'use strict';

// Content script — runs in all frames (isolated world)
// Detects Microsoft Office Online Viewer URL and extracts Azure Blob SAS URL for PPTX

(function () {
  const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];
  let reported = false;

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

  function extractSasUrl(officeViewerUrl) {
    try {
      const srcMatch = officeViewerUrl.match(/[?&]src=([^"&\s]+)/);
      if (!srcMatch) return null;
      let url = decodeURIComponent(srcMatch[1]);
      // Handle double-encode: %25xx → %xx → char
      if (url.includes('%')) {
        try { url = decodeURIComponent(url); } catch { /* keep single-decoded */ }
      }
      if (!url.startsWith('https://')) return null;
      return url;
    } catch {
      return null;
    }
  }

  function extractFilename(sasUrl) {
    try {
      const path = sasUrl.split('?')[0];
      const name = path.split('/').pop();
      return decodeURIComponent(name) || 'document.pptx';
    } catch {
      return 'document.pptx';
    }
  }

  function reportPptx(url, filename) {
    if (reported) return;
    reported = true;
    // Truncate URL in log — SAS URL contains signature
    console.log('[LW-DL PPTX] Detected:', filename, '| URL:', url.slice(0, 100) + '...');
    chrome.runtime.sendMessage({
      action: 'pptxDetected',
      url,
      filename,
      frameUrl: location.href,
    }).catch(err => console.warn('[LW-DL PPTX] sendMessage failed:', err.message));
  }

  function scanForPptx() {
    try {
      const html = document.documentElement.outerHTML;
      const urls = html.match(/https?:\/\/[^\s"'<>\)\\]+/gi) || [];
      const officeUrl = urls.find(u => u.includes('view.officeapps.live.com'));
      if (!officeUrl) return false;

      const sasUrl = extractSasUrl(officeUrl);
      if (!sasUrl) return false;

      const filename = extractFilename(sasUrl);
      reportPptx(sasUrl, filename);
      return true;
    } catch {
      return false;
    }
  }

  function setupObserver() {
    if (!document.body) return;
    let observer = null;
    const timeout = setTimeout(() => {
      if (observer) observer.disconnect();
    }, 10000);

    observer = new MutationObserver(() => {
      if (scanForPptx()) {
        clearTimeout(timeout);
        observer.disconnect();
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  async function init() {
    if (!location.hostname) return;
    const allowed = await isAllowedDomain(location.hostname);
    if (!allowed) return;
    if (!scanForPptx()) {
      setupObserver();
    }
  }

  init();
})();
