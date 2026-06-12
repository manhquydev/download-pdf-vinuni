# Research: Extension Upgrade Architecture

## Current State Summary

Extension: `LearnWorlds PDF Downloader` v1.0.0 — MV3, Chrome 102+

| File | Role |
|------|------|
| `manifest.json` | MV3 config, permissions, content script entries |
| `background.js` | Service Worker: message router, PDF storage, downloads, badge |
| `content/detector.js` | Content Script (isolated world): domain check, injector, relay |
| `content/injected.js` | MAIN world: PDF.js bridge, URL capture via `webviewerloaded` + poll |
| `popup/popup.js` | List PDFs, countdown, download trigger |
| `options/options.js` | Domain whitelist CRUD |

---

## Upgrade Goal

Add **PPTX slide download** alongside existing PDF download.  
Key constraint: minimize code duplication; share storage schema pattern, badge logic, popup UI, download handler.

---

## Architecture Changes Required

### 1. `content/detector.js` — PPTX scan alongside PDF injection

Current: injects `injected.js` when on allowed domain.  
Add: after injecting, also start PPTX scan on the current frame.

PPTX scanner logic (stays in isolated world — no MAIN world needed):
```
if (document.title includes 'Html Player' OR href matches playerFrame pattern)
  → scan outerHTML for officeapps URL
  → if found: report immediately
  → else: set MutationObserver with 10s timeout
```

**File ownership concern:** detector.js grows by ~50 lines. Still under 200 LOC target.  
Alternative: extract to `content/pptx-scanner.js` (separate file, injected the same way).

### 2. `background.js` — extend for PPTX

Add handlers:
- `pptxDetected` action → `handlePptxDetected()` (mirrors `handlePdfDetected`)
- Storage key: `pptx_${tabId}`
- SAS expiry parsing (ISO datetime vs JWT payload)
- `handleDownload` already generic (reads entry.url, entry.filename) — needs extension for `.pptx` filename sanitization

`updateBadge` already counts all `pdf_*` keys → extend to also count `pptx_*` keys.

**Lines added:** ~50 lines. background.js currently ~180 lines → ~230 (within limit).

### 3. `popup/popup.js` — unified file list

Current: renders only `pdf_*` entries.  
Change: render all `pdf_*` + `pptx_*` entries.  
Add: visual type indicator (PDF 🗎 / PPTX 📊) or badge/chip in UI.

The `getPdfList` message → consider renaming to `getFileList` or add `getPptxList`.  
**Simpler**: keep `getPdfList` action name, have background return both types.

### 4. `manifest.json` — new domain + resource

- `web_accessible_resources`: if pptx-scanner.js is separate, add it  
- `host_permissions`: already `<all_urls>` → no change needed  
- `web_accessible_resources` matches: already covers `*.vinuni.edu.vn` → PPTX detection in playerFrame iframe works

### 5. `options/options.js` — no change needed

SAS URL domain (`lwfiles.blob.core.windows.net`) is the download target, not the LMS domain. The domain whitelist controls which LMS pages the extension activates on — that stays as is.

---

## File Change Summary

| File | Change Type | Delta |
|------|-------------|-------|
| `content/detector.js` | Modify | +50 lines (PPTX scan logic) |
| `background.js` | Modify | +50 lines (PPTX handlers) |
| `popup/popup.js` | Modify | +20 lines (render PPTX items) |
| `popup/popup.html` | Modify | Minor (type label) |
| `manifest.json` | Modify | +3 lines (if new resource file) |
| `content/pptx-scanner.js` | **New** (optional) | ~80 lines |

---

## Storage Schema Extension

```javascript
// New entry type in chrome.storage.session
{
  "pptx_${tabId}": {
    url: "https://lwfiles.blob.core.windows.net/...",
    filename: "day12-cloud-services.pptx",
    expiresAt: 1717274400000,
    tabId: 42,
    detectedAt: 1717274285000,
    fileType: "pptx"  // new field for UI rendering
  }
}
```

Existing `pdf_*` entries gain: `fileType: "pdf"` for UI. Or infer from key prefix.

---

## Key Decision: Inline vs Separate PPTX Scanner

| Option | Pros | Cons |
|--------|------|------|
| Inline in detector.js | Less files, simpler manifest | detector.js ~230 lines (over 200 limit) |
| Separate pptx-scanner.js | Respects 200 LOC limit, separation of concerns | Additional file, manifest entry needed |

**Recommendation:** Separate `content/pptx-scanner.js` — stays within LOC convention and isolates PPTX-specific logic cleanly.

---

## Unresolved Questions
1. Does pptx-scanner.js need MAIN world access? (No — `document.documentElement.outerHTML` accessible in isolated world)
2. Should `getPdfList` action be renamed `getFileList` for semantic correctness? (Backward-compatible concern — popup.js sends the message, no external API)
3. How to handle multiple PPTX slides on same tab? Current PDF model: 1 entry per tab (overwrite). Same behavior OK for PPTX.
