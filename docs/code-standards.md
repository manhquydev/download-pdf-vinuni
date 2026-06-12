# LearnWorlds PDF Downloader — Code Standards

## Overview

This codebase follows vanilla JavaScript (no transpilation, no build tools) and MV3 Chrome Extension conventions. All code must work in Chrome 102+ without bundling or polyfills.

---

## File Organization

```
├── manifest.json                      (MV3config, permissions, scripts)
├── background.js                      (Service Worker entry point)
├── content/
│   ├── detector.js                   (Content Script)
│   └── injected.js                   (MAIN world injection)
├── popup/
│   ├── popup.html                    (UI template)
│   ├── popup.js                      (Popup logic)
│   └── popup.css                     (Popup styles)
├── options/
│   ├── options.html                  (Options UI template)
│   ├── options.js                    (Options logic)
│   └── options.css                   (Options styles)
└── icons/                            (PNG assets)
```

**Naming:**
- **Files:** kebab-case for JS/HTML/CSS (e.g., `popup.html`, `detector.js`)
- **Directories:** lowercase, descriptive (content, popup, options, icons)
- **No build intermediate files** — source files are final artifacts

---

## JavaScript Style

### 1. Strict Mode & Initialization

Every JS file starts with `'use strict';`:

```javascript
'use strict';

// Initialization code follows
```

**Why:** Prevents implicit globals, catches common mistakes.

---

### 2. Naming Conventions

| Category | Convention | Example |
|----------|-----------|---------|
| Constants | UPPER_SNAKE_CASE | `DEFAULT_DOMAINS`, `PDF_TTL_MS` |
| Variables | camelCase | `currentPdfs`, `storageKey`, `expiresAt` |
| Functions | camelCase | `handlePdfDetected()`, `updateBadge()` |
| Event listeners | on{Action} or handle{Action} | `onMessage`, `handleDownload()` |
| CSS classes | kebab-case | `.pdf-item`, `.btn-download`, `.msg-error` |
| Data attributes | kebab-case | `data-lw-injected`, `data-key` |

---

### 3. Function Organization & Comments

Group related logic with section headers:

```javascript
// ── PDF Detection ─────────────────────────────────────────────────────────────

async function handlePdfDetected(message, sender) {
  // Implementation
}

// ── Download ──────────────────────────────────────────────────────────────────

function matchesDomain(hostname, pattern) {
  // Implementation
}
```

**Comment Style:**
- Section headers: `// ── Section Name ────` (ASCII art, no ambiguity)
- Inline logic: Explain "why", not "what"
  ```javascript
  // GOOD: Explains intent
  // Cap at 5 minutes to prevent spoofed exp claims
  expiresAt = Math.min(payload.exp * 1000, Date.now() + 300000);

  // AVOID: Explains what code does (obvious from code)
  // Set expiresAt to the minimum of payload.exp and 5 minutes
  ```
- Guard comments: Explain preconditions
  ```javascript
  // Only use exp if it's a finite number (prevents NaN/Infinity expiresAt)
  if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
  ```

---

### 4. Error Handling

Use try-catch for risky operations. Provide context in error logs:

```javascript
// Good: Contextual error, silent fallback
try {
  const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const payload = JSON.parse(atob(b64));
  // use payload.exp
} catch {
  // use default TTL
}

// Good: Log with context
try {
  await chrome.storage.session.set({ [key]: entry });
} catch (err) {
  console.error('[LW-DL] Storage error:', err.message);
  return;
}

// Avoid: Silent failures without logging
try {
  someRiskyOperation();
} catch {
  // nothing
}
```

**Logging Format:**
- Prefix all logs with `[LW-DL]` for easy filtering in DevTools
- Use appropriate level: `console.log()` for info, `console.error()` for errors
- Include relevant context: filename, operation, result

```javascript
console.log('[LW-DL] PDF detected:', filename, 'expires in', Math.round((expiresAt - Date.now()) / 1000), 's');
console.error('[LW-DL] Storage error:', err.message);
```

---

### 5. HTML Escaping & Security

Always escape user-controlled strings before inserting into DOM:

```javascript
// Good: HTML-safe output
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Usage in template string
const html = `<div>${escapeHtml(userInput)}</div>`;

// Avoid: Direct insertion
const html = `<div>${userInput}</div>`; // XSS risk!
```

---

### 6. Event Listeners & Cleanup

When adding event listeners, document the listener and ensure cleanup where needed:

```javascript
// Good: Explicit cleanup on interval
let countdownInterval = null;

document.addEventListener('DOMContentLoaded', () => {
  if (countdownInterval) clearInterval(countdownInterval);
  countdownInterval = setInterval(updateCountdowns, 1000);
});

// Avoid: Orphaned intervals
setInterval(() => { /* ... */ }, 1000);  // never cleared
```

For popup/options, cleanup is not critical (short-lived documents), but intervals should be paused when possible.

---

### 7. Async/Await Pattern

Use async/await, not Promise chains:

```javascript
// Good
async function init() {
  const { allowedDomains = DEFAULT_DOMAINS } = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
  const allowed = await isAllowedDomain(hostname);
  // continue
}

// Avoid: Promise chains (harder to read)
function init() {
  return chrome.storage.sync.get(...)
    .then(result => { /* ... */ });
}
```

Always return true from message listeners if response is async:

```javascript
// Correct: keeps channel open for async response
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'downloadPdf') {
    handleDownload(message.storageKey).then(sendResponse);
    return true;  // Signal: response is async
  }
  return false;  // Synchronous (or no response)
});
```

---

### 8. Guard Clauses & Early Returns

Use guard clauses to exit early, reducing nesting:

```javascript
// Good: Early return guards
async function handlePdfDetected(message, sender) {
  const { url, filename } = message;
  if (!url) return;  // Guard: missing required field

  const tabId = sender.tab?.id;
  // ... continue with valid data
}

// Avoid: Deep nesting
async function handlePdfDetected(message, sender) {
  if (message.url) {
    const tabId = sender.tab?.id;
    // ... (more nesting below)
  }
}
```

---

### 9. String Formatting

Use template literals for multi-part strings:

```javascript
// Good
const key = `pdf_${tabId}`;
const msg = `${validCount} PDF${validCount !== 1 ? 's' : ''} detected`;

// Avoid
const key = 'pdf_' + tabId;
const msg = validCount + ' PDF' + (validCount !== 1 ? 's' : '') + ' detected';
```

---

## Chrome Extension APIs

### 1. Storage Access Pattern

Always provide default values:

```javascript
// Good: Falls back if storage empty
const { allowedDomains = DEFAULT_DOMAINS } = await chrome.storage.sync.get({ 
  allowedDomains: DEFAULT_DOMAINS 
});

// Avoid: Crashes if key missing
const { allowedDomains } = await chrome.storage.sync.get('allowedDomains');
if (!allowedDomains) { /* handle null */ }
```

---

### 2. Message Routing Pattern

Centralize message handling with early returns:

```javascript
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'pdfDetected') {
    handlePdfDetected(message, sender);
    return false;  // No response needed
  }
  if (message.action === 'downloadPdf') {
    handleDownload(message.storageKey).then(sendResponse);
    return true;  // Async response
  }
  if (message.action === 'getPdfList') {
    getPdfList().then(sendResponse);
    return true;
  }
  return false;  // Unknown action
});
```

**Why separate functions:** Keeps message router clean, makes each handler testable.

---

### 3. Validation Before Download

Always validate URL and filename:

```javascript
// Domain validation
const parsed = new URL(entry.url);
if (parsed.protocol !== 'https:') {
  return { error: 'invalid_url', message: 'Only HTTPS URLs are allowed.' };
}
const { allowedDomains = DEFAULT_DOMAINS } = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
if (!allowedDomains.some(d => matchesDomain(parsed.hostname, d))) {
  return { error: 'invalid_url', message: 'URL domain is not in the allowed list.' };
}

// Filename sanitization
let safeFilename = rawName
  .replace(/[/\\]/g, '_')      // path separators
  .replace(/\.\./g, '_')       // parent dir refs
  .replace(/^\./, '_')         // hidden files
  || 'document.pdf';           // fallback
if (!safeFilename.toLowerCase().endsWith('.pdf')) 
  safeFilename += '.pdf';
```

---

## CSS Style

### 1. Organization

Group styles by component/section:

```css
/* ── Header ──────────────────────────────────────────────────────── */
header {
  display: flex;
  justify-content: space-between;
}

/* ── PDF List ────────────────────────────────────────────────────── */
.pdf-item {
  display: flex;
  gap: 10px;
}

/* ── Buttons ─────────────────────────────────────────────────────── */
.btn-download {
  padding: 8px 12px;
}
```

---

### 2. Naming & States

Use BEM-inspired naming with state modifiers:

```css
/* Component */
.pdf-item { }

/* Component child */
.pdf-item .pdf-filename { }
.pdf-item .pdf-timer { }
.pdf-item .btn-download { }

/* State modifiers */
.pdf-timer.ok { color: green; }
.pdf-timer.warning { color: orange; }
.pdf-timer.expired { color: red; }

.btn-download:disabled { opacity: 0.5; }
```

---

### 3. Colors & Constants

Define theme colors at the top:

```css
:root {
  --color-primary: #1f2937;
  --color-error: #ef4444;
  --color-success: #10b981;
  --color-warning: #f59e0b;
  --color-border: #e5e7eb;
  --spacing-sm: 8px;
  --spacing-md: 12px;
}
```

---

## HTML Best Practices

### 1. Accessibility

- Always include `lang` attribute on `<html>`
- Use semantic HTML: `<header>`, `<footer>`, `<main>` where appropriate
- Use `title` attributes on buttons/icons
- Data attributes for JS hooks: `data-key`, `data-index`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>LearnWorlds PDF Downloader</title>
</head>
<body>
  <header>
    <h1>PDF Downloader</h1>
    <a href="#" id="settings-link" title="Settings">⚙</a>
  </header>
  <div id="pdf-list"></div>
  <script src="popup.js"></script>
</body>
</html>
```

---

### 2. Script Loading

- Always load scripts at the bottom of body
- Use small, focused JS files (keep each < 200 lines where practical)
- No inline `<script>` tags with business logic

---

## Testing Strategy

### Manual Testing Checklist

- [ ] PDF detection works on allowed domains only
- [ ] JWT expiry timer counts down correctly
- [ ] Download button disabled when PDF expired
- [ ] Filename sanitizes special characters (path sep, parent refs)
- [ ] Multiple PDFs from different tabs don't collide
- [ ] Domain whitelist add/remove persists across session
- [ ] Badge updates on PDF add/expire/download
- [ ] Error messages display with appropriate context

### Debug Mode

Enable detailed logging by uncommenting console statements. Use DevTools Console filter `[LW-DL]` to see extension logs.

---

## Performance Guidelines

- **Content script injection:** Only injects once per frame (idempotency guard)
- **Storage queries:** Batch get/set operations where possible
- **DOM updates in popup:** Only update DOM when values change (avoid redundant re-renders)
- **Memory:** No persistent caching of PDFs beyond session storage scope

---

## Security Checklist

- [ ] All user inputs escaped before DOM insertion (escapeHtml)
- [ ] JWT signature NOT validated (avoids crypto dependency), but exp claim capped
- [ ] Filename sanitized (no path traversal, no parent refs)
- [ ] Domain whitelist enforced before download
- [ ] HTTPS-only for download URLs
- [ ] postMessage origin checked in content script
- [ ] No credentials stored in extension (uses Chrome session cookies)

---

## Common Patterns

### Pattern: Background → Popup Communication

```javascript
// In popup.js
const response = await chrome.runtime.sendMessage({ action: 'getPdfList' });
const { pdfs } = response;

// In background.js
if (message.action === 'getPdfList') {
  getPdfList().then(sendResponse);
  return true;  // Keep channel open for async response
}
```

---

### Pattern: Options Persistence with Sync Listener

```javascript
// Load on init
const { allowedDomains = DEFAULT_DOMAINS } = 
  await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });

// Listen for external changes (multi-tab sync)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.allowedDomains) {
    currentDomains = changes.allowedDomains.newValue;
    renderDomainList(currentDomains);
  }
});
```

---

### Pattern: Safe JWT Parsing

```javascript
let expiresAt = Date.now() + PDF_TTL_MS;
try {
  const jwt = new URL(url).searchParams.get('jwt');
  if (jwt) {
    const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64));
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      expiresAt = Math.min(payload.exp * 1000, Date.now() + 300000);
    }
  }
} catch {
  // Use default TTL
}
```

---

## Linting & Formatting

No strict linting enforced. Aim for:
- Consistent indentation (2 spaces for JS/HTML/CSS)
- No trailing whitespace
- Lines under 100 characters preferred (not strict)
- Readable, self-documenting variable names

Use your editor's formatter (Prettier, if available), but code does not require it to run.

---

## Changelog & Versioning

When modifying code:
1. Update manifest.json version (semver)
2. Document change rationale in code comments if non-obvious
3. Test against Chrome 102+ (minimum target)

No separate changelog file. All decisions documented in code or this standards file.
