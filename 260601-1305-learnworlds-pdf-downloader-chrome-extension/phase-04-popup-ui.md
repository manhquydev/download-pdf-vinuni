---
phase: 4
title: Popup UI
status: completed
priority: P1
effort: 3h
dependencies:
  - 3
---

# Phase 4: Popup UI

## Overview

Build the popup that users see when clicking the extension icon. Shows a list of detected PDFs with filename, JWT countdown timer, and a Download button. Handles three states: empty (no PDFs detected), loaded (list with timers), and downloading (button disabled + spinner). Polls the background for updates every second to keep countdowns live.

## Context Links

- [Phase 3: Download Logic](./phase-03-download-logic.md)

## Requirements

- Functional: display list of detected PDFs with filename and time remaining
- Functional: Download button per item; disabled when JWT expired
- Functional: countdown updates in real-time (every second)
- Functional: shows download success/error feedback
- Functional: links to settings (Options page)
- Non-functional: popup width 320px, clean minimal design, no external CSS libraries

## Architecture

```
popup.html → popup.js (DOMContentLoaded)
  1. sendMessage({action: 'cleanupExpired'})
  2. sendMessage({action: 'getPdfList'}) → render list
  3. setInterval(1000) → update countdowns + re-render if any expired
  4. User clicks Download → sendMessage({action: 'downloadPdf', storageKey})
     → update button state → show result message
```

## Related Code Files

- Modify: `popup/popup.html`
- Modify: `popup/popup.js`
- Modify: `popup/popup.css`

## Implementation Steps

### Step 1: `popup/popup.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LearnWorlds PDF Downloader</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div id="app">
    <header>
      <h1>PDF Downloader</h1>
      <a href="#" id="settings-link" title="Settings">⚙</a>
    </header>
    <div id="pdf-list"></div>
    <footer id="footer">Open a PDF unit to detect files.</footer>
  </div>
  <script src="popup.js"></script>
</body>
</html>
```

### Step 2: `popup/popup.css`

```css
* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  width: 340px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 13px;
  background: #fff;
  color: #333;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 8px;
  border-bottom: 1px solid #eee;
}

h1 {
  font-size: 14px;
  font-weight: 600;
  color: #1a73e8;
}

#settings-link {
  font-size: 16px;
  text-decoration: none;
  color: #666;
  cursor: pointer;
}

#settings-link:hover { color: #333; }

#pdf-list {
  padding: 6px 0;
  max-height: 400px;
  overflow-y: auto;
}

.pdf-item {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid #f5f5f5;
  gap: 8px;
}

.pdf-item:last-child { border-bottom: none; }

.pdf-info {
  flex: 1;
  overflow: hidden;
}

.pdf-filename {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}

.pdf-timer {
  font-size: 11px;
  margin-top: 2px;
}

.pdf-timer.ok { color: #34a853; }
.pdf-timer.warning { color: #fbbc04; }
.pdf-timer.expired { color: #ea4335; }

.btn-download {
  flex-shrink: 0;
  padding: 5px 10px;
  font-size: 12px;
  border: none;
  border-radius: 4px;
  background: #1a73e8;
  color: #fff;
  cursor: pointer;
  white-space: nowrap;
}

.btn-download:hover:not(:disabled) { background: #1557b0; }

.btn-download:disabled {
  background: #ccc;
  cursor: not-allowed;
}

.btn-download.downloading {
  background: #5f6368;
}

.msg-success { color: #34a853; font-size: 11px; margin-top: 2px; }
.msg-error { color: #ea4335; font-size: 11px; margin-top: 2px; }

footer {
  padding: 8px 12px;
  font-size: 11px;
  color: #888;
  border-top: 1px solid #eee;
  text-align: center;
}

.empty-state {
  padding: 20px 12px;
  text-align: center;
  color: #888;
}
```

### Step 3: `popup/popup.js`

```js
'use strict';

let timerInterval = null;

function formatTime(secondsLeft) {
  if (secondsLeft <= 0) return { text: 'Expired', cls: 'expired' };
  if (secondsLeft < 30) return { text: `${secondsLeft}s left`, cls: 'warning' };
  return { text: `${secondsLeft}s left`, cls: 'ok' };
}

function renderPdfList(pdfs) {
  const container = document.getElementById('pdf-list');
  const footer = document.getElementById('footer');

  if (!pdfs || pdfs.length === 0) {
    container.innerHTML = '<div class="empty-state">No PDFs detected.<br>Open a PDF unit in LearnWorlds.</div>';
    footer.textContent = 'Open a PDF unit to detect files.';
    return;
  }

  footer.textContent = `${pdfs.length} PDF${pdfs.length > 1 ? 's' : ''} detected`;

  container.innerHTML = pdfs.map(pdf => {
    const timer = formatTime(pdf.secondsLeft);
    const isExpired = pdf.isExpired;
    return `
      <div class="pdf-item" data-key="${pdf.storageKey}">
        <div class="pdf-info">
          <div class="pdf-filename" title="${escapeHtml(pdf.filename)}">${escapeHtml(pdf.filename)}</div>
          <div class="pdf-timer ${timer.cls}">${timer.text}</div>
          <div class="pdf-msg"></div>
        </div>
        <button class="btn-download" data-key="${pdf.storageKey}" ${isExpired ? 'disabled' : ''}>
          ${isExpired ? 'Expired' : 'Download'}
        </button>
      </div>
    `;
  }).join('');

  // Attach click handlers
  container.querySelectorAll('.btn-download').forEach(btn => {
    btn.addEventListener('click', () => handleDownloadClick(btn));
  });
}

function updateCountdowns(pdfs) {
  const now = Date.now();
  pdfs.forEach(pdf => {
    const item = document.querySelector(`.pdf-item[data-key="${pdf.storageKey}"]`);
    if (!item) return;

    const secondsLeft = Math.max(0, Math.round((pdf.expiresAt - now) / 1000));
    const isExpired = now > pdf.expiresAt;
    const timer = formatTime(secondsLeft);

    const timerEl = item.querySelector('.pdf-timer');
    const btn = item.querySelector('.btn-download');

    if (timerEl) {
      timerEl.textContent = timer.text;
      timerEl.className = `pdf-timer ${timer.cls}`;
    }
    if (btn && !btn.classList.contains('downloading')) {
      btn.disabled = isExpired;
      btn.textContent = isExpired ? 'Expired' : 'Download';
    }
  });
}

async function handleDownloadClick(btn) {
  const storageKey = btn.dataset.key;
  const item = btn.closest('.pdf-item');
  const msgEl = item.querySelector('.pdf-msg');

  btn.disabled = true;
  btn.textContent = 'Downloading…';
  btn.classList.add('downloading');

  const result = await chrome.runtime.sendMessage({ action: 'downloadPdf', storageKey });

  btn.classList.remove('downloading');

  if (result && result.success) {
    btn.textContent = 'Downloaded!';
    msgEl.textContent = `✓ Saved: ${result.filename}`;
    msgEl.className = 'pdf-msg msg-success';
  } else {
    btn.disabled = false;
    btn.textContent = 'Retry';
    const errMsg = (result && result.message) ? result.message : 'Download failed.';
    msgEl.textContent = '✗ ' + errMsg;
    msgEl.className = 'pdf-msg msg-error';
  }
}

// Finding 15 fix: include single-quote to prevent attribute context breakout
function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function init() {
  // Clean up expired entries first
  await chrome.runtime.sendMessage({ action: 'cleanupExpired' });

  // Load and render PDF list
  const response = await chrome.runtime.sendMessage({ action: 'getPdfList' });
  const pdfs = (response && response.pdfs) ? response.pdfs : [];
  renderPdfList(pdfs);

  // Start countdown timer
  let currentPdfs = pdfs;
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    updateCountdowns(currentPdfs);
  }, 1000);

  // Finding 11 fix: removed 5-second full re-render polling.
  // The popup only lives while the user has it open; any PDF detection happened before popup open.
  // The 1-second countdown loop is sufficient for all UI updates.
}

// Settings link
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('settings-link').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  init();
});
```

## Todo List

- [ ] Write popup.html with header, list area, footer
- [ ] Write popup.css with clean minimal styling
- [ ] Write popup.js with render, countdown, download click handler
- [ ] Test: popup shows list of detected PDFs
- [ ] Test: countdown decrements every second
- [ ] Test: Download button triggers download + shows success message
- [ ] Test: expired entry shows "Expired" with disabled button
- [ ] Test: settings icon opens options page

## Success Criteria

- [ ] Popup opens within 200ms of clicking extension icon
- [ ] PDF list shows filename + countdown for each detected PDF
- [ ] Countdown updates every second
- [ ] Download button works and shows success/error feedback
- [ ] Expired entries are clearly disabled and labeled

## Risk Assessment

- **Popup closes during download**: Chrome keeps the message channel alive even if popup closes. Download will still complete. Mitigation: nothing needed.
- **Long filenames overflow**: CSS `text-overflow: ellipsis` handles this. Full name accessible via `title` attribute.
- **No PDFs in first 5s**: Re-render polling covers this. User can also close/reopen popup.

## Security Considerations

- `escapeHtml()` prevents XSS from PDF filenames injected into innerHTML.
- Never render raw URL content as HTML.

## Next Steps

→ Phase 5: Build options page for domain management
