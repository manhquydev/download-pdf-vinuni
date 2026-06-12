# LearnWorlds PDF Downloader — System Architecture

## Overview

This is a Manifest V3 Chrome Extension that detects and downloads PDF files from LearnWorlds LMS (and compatible systems using PDF.js + JWT). The extension operates without direct download UI, instead capturing PDFs as they're loaded in the viewer.

**Target Platforms:** Chrome 102+  
**Key Tech:** Vanilla JavaScript, MV3, no build tools

---

## Core Architecture

### 1. Extension Structure

```
LearnWorlds PDF Downloader (MV3)
├── manifest.json              (MV3 config: permissions, scripts, resources)
├── background.js              (Service Worker: message router, storage, downloads)
├── content/
│   ├── detector.js           (Content Script: domain filter, injector)
│   └── injected.js           (MAIN world: PDF.js bridge, URL capture)
├── popup/
│   ├── popup.html            (Detected PDF list UI)
│   ├── popup.js              (List render, countdown, download trigger)
│   └── popup.css             (Styling)
├── options/
│   ├── options.html          (Domain whitelist config)
│   ├── options.js            (Add/remove/reset domains)
│   └── options.css           (Styling)
└── icons/                     (16, 48, 128 px PNG)
```

---

## Data Flow

### Phase 1: PDF Detection (Content Script → Service Worker)

```
User opens PDF unit in LearnWorlds
       ↓
detector.js (Content Script, isolated world)
  ├─ Checks if hostname is in allowedDomains
  ├─ If allowed, injects injected.js via web_accessible_resources
  └─ Listens for 'lw-pdf-detected' messages from injected.js

injected.js (MAIN world, same context as page)
  ├─ Listens for 'webviewerloaded' event (PDF.js initialization)
  ├─ Polls window.PDFViewerApplication.url for up to 5 seconds
  ├─ Extracts filename from PDF URL
  └─ Sends 'lw-pdf-detected' message to detector.js
       ↓ (cross-world via postMessage)

detector.js
  └─ Forwards message to Service Worker via chrome.runtime.sendMessage
       ↓

background.js (Service Worker)
  └─ handlePdfDetected()
       ├─ Parses JWT from URL to extract expiry time
       ├─ Stores PDF entry in chrome.storage.session (scoped to tab)
       ├─ Updates badge count
       └─ Guards against JWT spoofing (caps exp to 5 min max)
```

**Key Points:**
- **Web-accessible injection** necessary because detector.js (isolated world) cannot access page globals
- **postMessage with origin check** prevents JWT leakage to third-party listeners
- **Session storage** auto-clears PDFs when tab closes, preventing stale entries

---

### Phase 2: PDF List & Download (Popup → Service Worker → Chrome API)

```
User clicks extension icon → popup.html loads
       ↓

popup.js
  ├─ Sends 'getPdfList' message to background
  ├─ Renders PDF entries with countdown timers
  ├─ Updates timer every 1 second
  └─ When user clicks "Download":
       ├─ Disables button, shows "Downloading…" state
       └─ Sends 'downloadPdf' message with storageKey
            ↓

background.js handleDownload()
  ├─ Retrieves PDF entry from chrome.storage.session
  ├─ Validates:
  │   ├─ URL is HTTPS
  │   ├─ Domain in allowedDomains list (with wildcard matching)
  │   ├─ JWT not expired
  │   └─ Filename sanitized (no path traversal, parent dir refs)
  ├─ Calls chrome.downloads.download()
  │   (Chrome download engine includes session cookies automatically)
  └─ Returns success or error response

popup.js
  └─ Shows download result: success message or error with reason
```

**Design Decisions:**
- **No fetch+blob in Service Worker** — MV3 Service Workers can't use Blob/URL.createObjectURL. Instead, pass URL directly to chrome.downloads API, which has full network access.
- **Filename sanitization** prevents directory traversal and hidden file creation
- **Domain whitelist** ensures extension only works on configured LMS systems

---

### Phase 3: Options Management (options.html ↔ chrome.storage.sync)

```
User opens extension options page
       ↓

options.js
  ├─ Loads allowedDomains from chrome.storage.sync
  ├─ Renders domain list with remove buttons
  ├─ On add:
  │   ├─ Validates domain format (prevents injection)
  │   ├─ Deduplicates against current list
  │   └─ Saves to chrome.storage.sync
  ├─ On remove:
  │   └─ Saves updated list
  └─ On reset:
       └─ Restores DEFAULT_DOMAINS

Sync listener (cross-tab awareness)
  └─ If options open in multiple tabs, updates all on storage change
```

**Storage Choice:**
- **chrome.storage.sync** for allowedDomains — persists across devices, survives uninstall/reinstall (within Chrome sync window)
- **chrome.storage.session** for PDFs — auto-clears when tab closes, prevents stale tokens

---

## Key Design Decisions

### 1. Why Inject into MAIN World?

PDF.js runs in the page's MAIN world, not isolated world. To access `window.PDFViewerApplication`, injected.js must run in MAIN world.

**Solution:** Define injected.js in `web_accessible_resources` + inject via `<script>` tag.

**Risks Mitigated:**
- Idempotency guard: check for `data-lw-injected` attribute to prevent re-injection on SPA navigation
- Origin check in postMessage to prevent JWT broadcast to third-party scripts

---

### 2. Why Dual-Layer Detection?

- **injected.js polls for 5 seconds** — catches PDFs that load slowly
- **injected.js listens for webviewerloaded event** — catches fast PDFs immediately
- **Guard against double-report** — flag prevents spamming if both mechanisms fire

---

### 3. JWT Expiry Parsing

```javascript
// Extract exp claim from JWT (without validation of signature)
const b64 = jwt.split('.')[1]
  .replace(/-/g, '+')  // base64url → base64
  .replace(/_/g, '/');
const payload = JSON.parse(atob(b64));
expiresAt = Math.min(payload.exp * 1000, Date.now() + 300000);
```

**Guards:**
- **Cap at 5 minutes** — prevents spoofed exp claims (LW tokens are ~120s)
- **Type check: `typeof payload.exp === 'number' && Number.isFinite(payload.exp)`** — prevents NaN/Infinity expiresAt
- **Try-catch wrapper** — malformed JWT falls back to 115s default TTL

---

### 4. Filename Sanitization

```javascript
let safeFilename = rawName
  .replace(/[/\\]/g, '_')      // path separators → underscore
  .replace(/\.\./g, '_')       // parent dir refs → underscore
  .replace(/^\./, '_');        // hidden file → underscore
if (!safeFilename.toLowerCase().endsWith('.pdf')) 
  safeFilename += '.pdf';
```

Prevents:
- `../../../etc/passwd` → `_____etc_passwd.pdf`
- `.bashrc` → `_bashrc.pdf`
- `file` → `file.pdf` (auto-adds extension)

---

### 5. Domain Matching with Wildcards

```javascript
function matchesDomain(hostname, pattern) {
  if (pattern.startsWith('*.')) {
    const base = pattern.slice(2);  // *.example.com → example.com
    return hostname === base || hostname.endsWith('.' + base);
  }
  return hostname === pattern || hostname.endsWith('.' + pattern);
}
```

Supports:
- Exact: `learnworlds.com` matches `learnworlds.com`
- Wildcard: `*.learnworlds.com` matches `school.learnworlds.com`
- Suffix: `learnworlds.com` matches `custom.school.learnworlds.com`

---

### 6. Badge Update Strategy

Badge count reflects **currently valid PDFs** (not expired):

```javascript
const validCount = Object.entries(allData)
  .filter(([key, entry]) => 
    key.startsWith('pdf_') && 
    now <= entry.expiresAt
  ).length;
```

Automatically clears when:
- All PDFs expire
- User closes tab (session storage cleared)
- `cleanupExpired()` is called (triggered on popup open)

---

## Storage Schema

### chrome.storage.session (Auto-Cleared per Tab)

```javascript
{
  "pdf_${tabId}": {
    url: "https://school.learnworlds.com/pdf-server/v2/stamp/pdf/doc.pdf?jwt=...",
    filename: "document.pdf",
    expiresAt: 1717274400000,  // ms
    tabId: 42,
    detectedAt: 1717274285000
  }
}
```

**Lifetime:** Expires when tab closes or on browser restart.

---

### chrome.storage.sync (Persistent)

```javascript
{
  "allowedDomains": [
    "learnworlds.com",
    "*.vinuni.edu.vn",
    "custom.school.edu"
  ]
}
```

**Lifetime:** Persists across sessions, survives uninstall (within Chrome sync window).

---

## Message Protocol

### PDFs in Session

1. **pdfDetected** (injected.js → detector.js → background.js)
   ```javascript
   { action: 'pdfDetected', url, filename, frameUrl }
   ```

2. **downloadPdf** (popup.js → background.js)
   ```javascript
   { action: 'downloadPdf', storageKey }
   ```
   Response: `{ success: true, downloadId, filename }` or `{ error, message }`

3. **getPdfList** (popup.js → background.js)
   ```javascript
   { action: 'getPdfList' }
   ```
   Response: `{ pdfs: [ { storageKey, filename, expiresAt, isExpired, secondsLeft } ] }`

4. **cleanupExpired** (popup.js → background.js)
   ```javascript
   { action: 'cleanupExpired' }
   ```
   Response: `{ removed: number }`

---

## Security Model

### Threat Model & Mitigations

| Threat | Mitigation |
|--------|-----------|
| **Spoofed JWT exp claim** | Cap expiresAt at 5 minutes max |
| **Path traversal in filename** | Sanitize: remove `/`, `\`, `..`, leading `.` |
| **XSS in filename** | Escape HTML in popup UI via `escapeHtml()` |
| **Domain bypass** | Whitelist checked in both detector + download handler |
| **Session cookie theft** | Use `credentials: 'include'` only in Service Worker context (not exposed to page) |
| **JWT broadcast to third-party scripts** | postMessage origin check: `location.origin` only |
| **Stale PDFs after tab close** | Session storage auto-clears |
| **Expired token download** | Check expiresAt before calling chrome.downloads |

---

## Extensibility

### Adding New LMS Platforms

1. Add domain to `DEFAULT_DOMAINS` in background.js, content/detector.js, options/options.js
2. Register in manifest.json `web_accessible_resources` matches
3. Ensure target LMS uses PDF.js with compatible initialization pattern (webviewerloaded event)

### Customizing JWT Parsing

If LMS uses different JWT claim names:
- Edit `background.js` line 40-50 (JWT parsing logic)
- Replace `payload.exp` with the correct claim path

### Branding & Icons

Replace `icons/*.png` with custom logo. Popup and options CSS also customizable via popup.css and options/options.css.

---

## Performance Notes

- **No polling after PDF detected** — uses event listener + one-time injection
- **Popup countdown efficient** — 1 second interval, DOM updates only on change
- **Storage queries minimal** — single `get(null)` to fetch all PDFs
- **Memory footprint small** — ~50 KB extension payload, session storage bounded by number of open tabs

---

## Browser Compatibility

- **Minimum:** Chrome 102 (MV3 requirement)
- **Tested:** Chrome 120+
- **Status:** No Edge/Firefox version (MV3 adoption pending)
