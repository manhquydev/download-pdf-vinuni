---
phase: 2
title: Detection Mechanism
status: completed
priority: P1
effort: 3h
dependencies:
  - 1
---

# Phase 2: Detection Mechanism

## Overview

Implement the two-script detection pipeline: `detector.js` (content script in isolated world) checks the current frame's domain against the allowed domains list, then injects `injected.js` into the page's MAIN world. `injected.js` reads `PDFViewerApplication.url` using the official PDF.js initialization events and relays the URL back via `postMessage`. The content script then forwards the URL to the service worker via `chrome.runtime.sendMessage`.

## Context Links

- [LearnWorlds technical analysis](../docs/LearnWorlds-PDF-Downloader.md)
- [Phase 1: Setup](./phase-01-setup-structure.md)

## Key Insights

1. **Isolated world problem**: Content scripts cannot call `PDFViewerApplication.initializedPromise` — it lives in the page's JS context. Solution: inject a `<script src="content/injected.js">` tag (uses `web_accessible_resources`).
2. **Official PDF.js pattern**: `document.addEventListener('webviewerloaded', () => PDFViewerApplication.initializedPromise.then(...))`. Falls back to direct polling at 100ms if the event already fired before script injection.
3. **Domain filtering**: Run check in `detector.js` before injecting to avoid loading on non-LearnWorlds sites. Domains loaded from `chrome.storage.sync`.

## Requirements

- Functional: detect `PDFViewerApplication.url` when user opens a PDF unit in LearnWorlds
- Functional: relay detected URL + filename to service worker
- Non-functional: detection must complete within the 120s JWT validity window
- Non-functional: no injection on non-whitelisted domains

## Architecture

```
detector.js (runs in iframe, isolated world)
  1. Load allowed domains from chrome.storage.sync
  2. Check: does current hostname match any allowed domain?
  3. No → exit silently
  4. Yes → inject injected.js via <script> tag
  5. Listen for window message: { type: 'lw-pdf-detected', url, filename }
  6. On message → chrome.runtime.sendMessage({ action: 'pdfDetected', url, filename, tabId, frameUrl })

injected.js (runs in iframe, MAIN world — same as page JS)
  1. Check if PDFViewerApplication already initialized (in case script loaded late)
  2. Listen for 'webviewerloaded' event on document
  3. Wait for PDFViewerApplication.initializedPromise
  4. Extract url and filename from PDFViewerApplication.url
  5. window.postMessage({ type: 'lw-pdf-detected', url, filename }, '*')
  6. Fallback: poll window.PDFViewerApplication?.url at 100ms for up to 5s

background.js onMessage handler (added in this phase):
  - action: 'pdfDetected' → store in chrome.storage.session
```

## Related Code Files

- Modify: `content/detector.js`
- Modify: `content/injected.js`
- Modify: `background.js` (add message listener)

## Implementation Steps

### Step 1: Implement `content/injected.js`

This script runs in the page's MAIN world and can access `window.PDFViewerApplication`.

```js
(function() {
  'use strict';

  // Finding 6 fix: guard prevents both webviewerloaded path and polling path
  // from calling reportPDF simultaneously (they are not mutually exclusive)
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
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
    const filename = extractFilename(url);
    window.postMessage({
      type: 'lw-pdf-detected',
      url: url,
      filename: filename
    }, '*');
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

  // Official PDF.js pattern: webviewerloaded fires before initializedPromise resolves
  document.addEventListener('webviewerloaded', () => {
    if (window.PDFViewerApplication && window.PDFViewerApplication.initializedPromise) {
      window.PDFViewerApplication.initializedPromise.then(() => {
        if (window.PDFViewerApplication.url) {
          reportPDF(window.PDFViewerApplication.url);
        }
      });
    }
  });

  // Fallback: script injected after PDF.js already loaded
  if (!checkAlreadyLoaded()) {
    pollForPDF(5000); // poll for up to 5 seconds
  }
})();
```

### Step 2: Implement `content/detector.js`

```js
(function() {
  'use strict';

  const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];

  function matchesDomain(hostname, pattern) {
    // pattern can be exact hostname or wildcard like "*.learnworlds.com"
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
    // Finding 5 fix: idempotency guard prevents double-injection on SPA navigation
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
        url: url,
        filename: filename,
        frameUrl: location.href
      });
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
```

### Step 3: Add `pdfDetected` handler to `background.js`

```js
const PDF_TTL_MS = 115000; // slightly under 120s JWT expiry

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'pdfDetected') {
    handlePdfDetected(message, sender);
  }
  return false;
});

async function handlePdfDetected(message, sender) {
  const { url, filename } = message;
  if (!url) return;

  // Parse JWT to get actual expiry
  let expiresAt = Date.now() + PDF_TTL_MS;
  try {
    const jwt = new URL(url).searchParams.get('jwt');
    if (jwt) {
      const payload = JSON.parse(atob(jwt.split('.')[1]));
      // Finding 12 fix: cap at 5 minutes max regardless of JWT claims (prevents spoofed exp)
      expiresAt = Math.min(payload.exp * 1000, Date.now() + 300000);
    }
  } catch {
    // use default TTL
  }

  const tabId = sender.tab?.id;
  // Finding 10 fix: key by tabId only so re-opening same PDF overwrites instead of accumulating
  const key = `pdf_${tabId}`;

  const entry = { url, filename, expiresAt, tabId, detectedAt: Date.now() };
  await chrome.storage.session.set({ [key]: entry });
  console.log('[LW-DL] PDF detected:', filename, 'expires in', Math.round((expiresAt - Date.now()) / 1000), 's');
}
```

### Step 4: Test detection

1. Open `chrome://extensions` → click "Inspect" on the service worker
2. Go to a LearnWorlds course page and open a PDF unit
3. Check service worker console for: `[LW-DL] PDF detected: <filename>`
4. Open DevTools on the LearnWorlds page → Console → check for any errors from detector.js

> **Finding 8 — Verify PDFViewerApplication.url before implementing:**
> Before writing `injected.js`, open a PDF unit in LearnWorlds, open DevTools Console in the
> `#playerFrame` iframe context, and run:
> ```js
> console.log(window.PDFViewerApplication?.url);
> console.log(window.PDFViewerApplication?._downloadUrl);
> ```
> Confirm the URL returned contains `?jwt=` and points to the actual PDF file (not the viewer HTML).
> If `.url` returns the viewer page URL (e.g. `/viewer.html?file=...`), use `._downloadUrl` or
> extract the `file=` query parameter instead. Document the correct property in a comment.

## Todo List

- [ ] Implement injected.js with webviewerloaded + polling fallback
- [ ] Implement detector.js with domain check + script injection + postMessage listener
- [ ] Add pdfDetected handler in background.js with JWT expiry parsing
- [ ] Test: open a PDF in LearnWorlds → service worker logs "PDF detected"
- [ ] Verify: non-LearnWorlds page does NOT trigger injection

## Success Criteria

- [ ] Opening a PDF unit in LearnWorlds triggers service worker log "PDF detected: <filename>"
- [ ] Non-whitelisted domains do not inject injected.js (check Network tab: no request for `injected.js` on google.com)
- [ ] JWT expiry is correctly parsed from URL (check log: "expires in ~115s")
- [ ] Polling fallback works if webviewerloaded fired before injection (test by adding deliberate 500ms delay)

## Risk Assessment

- **Race condition**: If the PDF.js viewer fully loads before `detector.js` runs, `webviewerloaded` won't fire. Mitigation: polling fallback in `injected.js`.
- **`web_accessible_resources` scope**: `injected.js` is accessible only to the extension's own content scripts. Other extensions can't load it. Safe.
- **postMessage security**: Only filter `event.source === window` + `event.data.type === 'lw-pdf-detected'`. Attacker on same origin could spoof messages. Acceptable risk for a local download tool.

## Security Considerations

- Never log or store the full JWT URL in places accessible to the page JS.
- `chrome.runtime.sendMessage` from content script to background is safe — only same-extension can receive.

## Next Steps

→ Phase 3: Implement download logic in background.js
