---
phase: 3
title: Download Logic
status: completed
priority: P1
effort: 2h
dependencies:
  - 2
---

# Phase 3: Download Logic

## Overview

Implement the download handler in `background.js`. When the popup requests a download, the service worker fetches the PDF URL with `credentials: 'include'` (session cookies auto-included by Chrome), converts to blob, creates an object URL, and calls `chrome.downloads.download()`. Also implement JWT expiry validation before attempting download and cleanup of expired entries from session storage.

## Context Links

- [Phase 2: Detection Mechanism](./phase-02-detection-mechanism.md)
- [LearnWorlds technical analysis](../docs/LearnWorlds-PDF-Downloader.md)

## Key Insights

1. **`chrome.downloads` + session cookies**: Chrome auto-includes all cookies for the domain when using `chrome.downloads.download({url})`. However, the JWT is in the URL query param — it's already embedded in the stored URL. No special auth headers needed.
2. **Service worker fetch + blob**: Use `fetch(url, {credentials: 'include'})` → `.blob()` → `URL.createObjectURL()` → pass to `chrome.downloads.download()`. The blob URL approach gives reliable filename control.
3. **JWT expiry check**: Before fetching, compare `expiresAt` against `Date.now()`. If expired, return error to popup so user gets clear feedback.
4. **Storage cleanup**: Purge expired entries from `chrome.storage.session` periodically (on popup open or on download attempt).

## Requirements

- Functional: download PDF file from stored URL on user request
- Functional: reject download if JWT already expired, return clear error message
- Functional: clean up expired entries from session storage
- Non-functional: download initiates within 2 seconds of user click
- Non-functional: filename must match original PDF filename

## Architecture

```
popup.js → chrome.runtime.sendMessage({action: 'downloadPdf', storageKey})
         → background.js handleDownload(storageKey)
              ├── chrome.storage.session.get(storageKey) → {url, filename, expiresAt}
              ├── Date.now() > expiresAt? → sendResponse({error: 'expired'})
              ├── fetch(url, {credentials: 'include'})
              │     ├── 401 → sendResponse({error: 'unauthorized'})
              │     └── ok → blob → createObjectURL
              └── chrome.downloads.download({url: blobUrl, filename})
                    └── sendResponse({success: true})
```

## Related Code Files

- Modify: `background.js` (add download handler, cleanup utility)

## Implementation Steps

### Step 1: Add download handler to `background.js`

Extend the message listener and add the download function:

```js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'pdfDetected') {
    handlePdfDetected(message, sender);
    return false;
  }
  if (message.action === 'downloadPdf') {
    handleDownload(message.storageKey).then(sendResponse);
    return true; // keep channel open for async response
  }
  if (message.action === 'getPdfList') {
    getPdfList().then(sendResponse);
    return true;
  }
  if (message.action === 'cleanupExpired') {
    cleanupExpired().then(sendResponse);
    return true;
  }
  return false;
});
```

### Step 2: Implement `handleDownload`

> **Finding 1 fix:** `URL.createObjectURL` does NOT exist in MV3 service workers (no browsing context).
> Pass the URL directly to `chrome.downloads.download()` — Chrome's download engine handles
> session cookies automatically. This also resolves Finding 7 (SW idle timeout): `chrome.downloads`
> returns immediately so the SW does not need to stay alive for the full download duration.

> **Finding 2 fix:** Validate URL domain before downloading (prevents SSRF via spoofed postMessage).
> Sanitize filename to prevent path traversal.

```js
const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];

function matchesDomain(hostname, pattern) {
  if (pattern.startsWith('*.')) {
    const base = pattern.slice(2);
    return hostname === base || hostname.endsWith('.' + base);
  }
  return hostname === pattern || hostname.endsWith('.' + pattern);
}

async function handleDownload(storageKey) {
  const data = await chrome.storage.session.get(storageKey);
  const entry = data[storageKey];

  if (!entry) {
    return { error: 'not_found', message: 'PDF entry not found. Try refreshing.' };
  }

  if (Date.now() > entry.expiresAt) {
    await chrome.storage.session.remove(storageKey);
    return { error: 'expired', message: 'JWT token expired. Reopen the PDF unit and try again.' };
  }

  // Finding 2: validate URL domain + scheme before any network request with credentials
  try {
    const parsed = new URL(entry.url);
    if (parsed.protocol !== 'https:') {
      return { error: 'invalid_url', message: 'Only HTTPS URLs are allowed.' };
    }
    const allowedResult = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
    const ok = allowedResult.allowedDomains.some(d => matchesDomain(parsed.hostname, d));
    if (!ok) {
      return { error: 'invalid_url', message: 'URL domain is not in the allowed list.' };
    }
  } catch {
    return { error: 'invalid_url', message: 'Malformed URL.' };
  }

  // Finding 2: sanitize filename — strip path separators and parent directory references
  const safeFilename = (entry.filename || 'document.pdf')
    .replace(/[/\\]/g, '_')
    .replace(/\.\./g, '_')
    .replace(/^\./, '_') || 'document.pdf';
  const filenameWithExt = safeFilename.toLowerCase().endsWith('.pdf')
    ? safeFilename : safeFilename + '.pdf';

  // Finding 1: pass URL directly to chrome.downloads — no fetch+blob needed in SW
  // Chrome download engine includes session cookies and handles the JWT-signed URL
  try {
    const downloadId = await chrome.downloads.download({
      url: entry.url,
      filename: filenameWithExt,
      conflictAction: 'uniquify'
    });
    return { success: true, downloadId, filename: filenameWithExt };
  } catch (err) {
    return { error: 'download_failed', message: err.message };
  }
}
```

### Step 3: Implement `getPdfList` (called by popup to get current PDF list)

```js
async function getPdfList() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();

  const pdfs = Object.entries(allData)
    .filter(([key]) => key.startsWith('pdf_'))
    .map(([key, entry]) => ({
      storageKey: key,
      filename: entry.filename,
      expiresAt: entry.expiresAt,
      isExpired: now > entry.expiresAt,
      secondsLeft: Math.max(0, Math.round((entry.expiresAt - now) / 1000)),
      detectedAt: entry.detectedAt
    }))
    .sort((a, b) => b.detectedAt - a.detectedAt); // newest first

  return { pdfs };
}
```

### Step 4: Implement `cleanupExpired` (called by popup on open)

> **Finding 13 note:** This function will be extended in Phase 6 to call `updateBadge()` after
> removal. Do not mark this function as "complete" until the Phase 6 badge call is merged in.

```js
async function cleanupExpired() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();

  const expiredKeys = Object.entries(allData)
    .filter(([key, entry]) => key.startsWith('pdf_') && now > entry.expiresAt)
    .map(([key]) => key);

  if (expiredKeys.length > 0) {
    await chrome.storage.session.remove(expiredKeys);
  }

  // Phase 6 will add: await updateBadge();
  return { removed: expiredKeys.length };
}
```

### Step 5: Test download flow manually

1. Open LearnWorlds PDF unit
2. Inspect service worker console → confirm "PDF detected" log
3. Open extension popup (placeholder UI for now)
4. In DevTools console of popup, test manually:
   ```js
   chrome.runtime.sendMessage({action: 'getPdfList'}, console.log);
   // Should show array with detected PDFs
   ```
5. Test download:
   ```js
   // Use the storageKey from getPdfList result
   chrome.runtime.sendMessage({action: 'downloadPdf', storageKey: 'pdf_123_...'}, console.log);
   // Should trigger Chrome download prompt
   ```

## Todo List

- [ ] Add multi-action message listener in background.js
- [ ] Implement `handleDownload` with JWT expiry check + fetch + chrome.downloads
- [ ] Implement `getPdfList` returning sorted, annotated PDF list
- [ ] Implement `cleanupExpired` utility
- [ ] Test: download completes successfully when JWT is valid
- [ ] Test: download returns `{error: 'expired'}` after 120s

## Success Criteria

- [ ] Calling `downloadPdf` from DevTools triggers a real Chrome download
- [ ] File downloads with correct original filename
- [ ] Expired JWT returns clear error object (not a crash or silent failure)
- [ ] `getPdfList` returns correct `secondsLeft` countdown value

## Risk Assessment

- **Blob URL memory leak**: If download never starts, blob URL stays in memory. Mitigation: `setTimeout` revocation after 10s.
- **Service worker idle timeout**: Chrome may put SW to sleep between detection and download. Mitigation: `chrome.storage.session` persists independently of SW lifetime; SW wakes on message.
- **Large PDF (100MB+)**: Fetching entire blob in memory before download may be slow. Acceptable for PDF documents (typically 1-50MB).

## Security Considerations

- JWT URL is stored in `chrome.storage.session` (in-memory only). Not written to disk. Cleared on browser restart.
- `credentials: 'include'` sends session cookies to the same domain. Do not change the URL domain before fetching.
- `conflictAction: 'uniquify'` avoids overwriting existing files silently.

## Next Steps

→ Phase 4: Build popup UI with PDF list and countdown timer
