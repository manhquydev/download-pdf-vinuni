# Phase 01 — PPTX Scanner Content Script

## Context Links
- Parent plan: [plan.md](./plan.md)
- Technical source: `docs/huong-dan-ky-thuat-tai-slide-learnworlds.md`
- Architecture research: `research/researcher-02-extension-upgrade-architecture.md`
- Detection research: `research/researcher-01-pptx-detection-sas-token.md`

---

## Overview

| Field | Value |
|-------|-------|
| Priority | P1 — gating all other phases |
| Status | completed |
| Description | Tạo `content/pptx-scanner.js` — content script chạy trong iframe `playerFrame` để phát hiện Office Online Viewer URL và trích xuất SAS token PPTX |

---

## Key Insights

- `playerFrame` là **same-origin** với trang cha LearnWorlds → `document.documentElement.outerHTML` readable từ isolated-world content script
- Office Online Viewer URL nằm trong HTML source của iframe dưới dạng string: `https://view.officeapps.live.com/op/view.aspx?src=https%3A%2F%2Flwfiles.blob...`
- Không cần inject vào MAIN world — isolated world đủ để đọc DOM
- SAS expiry dùng param `se=` (ISO 8601) khác với JWT `exp` (Unix ms)
- Double-decode cần thiết: `%2F` → `/` rồi còn `%25xx` → `%xx`
- Phải guard double-report như injected.js (flag `reported`)

---

## Requirements

**Functional:**
- Phát hiện URL `view.officeapps.live.com` trong `document.documentElement.outerHTML`
- Giải mã SAS URL từ param `?src=` của Office Viewer URL
- Parse `se=` expiry và extract filename
- Gửi `postMessage` type `lw-pptx-detected` đến detector.js relay (hoặc `chrome.runtime.sendMessage` trực tiếp)
- Xử lý trường hợp URL chưa có khi script load → MutationObserver + timeout 10s
- Guard against double-report

**Non-functional:**
- File ≤ 200 LOC
- Isolated world — không cần MAIN world
- No external deps

---

## Architecture

### Execution Model

```
manifest.json content_scripts
  → pptx-scanner.js (isolated world, all_frames: true, document_idle)
       ↓ runs in playerFrame iframe (same-origin)
  
  Step 1: scanForPptx() — regex search outerHTML
  Step 2: if found → extractSasUrl() → parseSasExpiry() → reportPptx()
  Step 3: if not found → MutationObserver (subtree, 10s timeout)
  Step 4: reportPptx() → chrome.runtime.sendMessage({ action: 'pptxDetected', ... })
```

### Message Sent to Background
```javascript
chrome.runtime.sendMessage({
  action: 'pptxDetected',
  url: 'https://lwfiles.blob.core.windows.net/...?sv=...&se=...&sig=...',
  filename: 'day12-cloud-services.pptx',
  frameUrl: location.href,
})
```

### SAS URL Extraction
```javascript
function extractSasUrl(officeViewerUrl) {
  const srcMatch = officeViewerUrl.match(/[?&]src=([^"&\s]+)/);
  if (!srcMatch) return null;
  let url = decodeURIComponent(srcMatch[1]);
  // Handle double-encode (%25 → %)
  if (url.includes('%')) url = decodeURIComponent(url);
  return url;
}
```

### SAS Expiry Parsing
```javascript
function parseSasExpiry(sasUrl) {
  const seMatch = sasUrl.match(/[?&]se=([^&]+)/);
  if (!seMatch) return Date.now() + 115000; // fallback
  const expireTime = new Date(decodeURIComponent(seMatch[1]));
  return Math.min(expireTime.getTime(), Date.now() + 300000); // cap 5 min
}
```

---

## Related Code Files

**Create:**
- `content/pptx-scanner.js` — new file, ~100 LOC

**Modify:**
- `manifest.json` — add pptx-scanner.js to content_scripts (Phase 4)

**Reference:**
- `content/injected.js` — pattern reference for guard + postMessage
- `content/detector.js` — sendMessage pattern reference

---

## Implementation Steps

1. Create `content/pptx-scanner.js` with IIFE wrapper (`'use strict'`)
2. Implement `scanForPptx()`:
   - `const html = document.documentElement.outerHTML`
   - regex `html.match(/https?:\/\/[^\s"'<>\)\\]+/gi)`
   - `urls.find(u => u.includes('view.officeapps.live.com'))`
3. Implement `extractSasUrl(officeUrl)` — double-decode `src=` param
4. Implement `parseSasExpiry(sasUrl)` — ISO 8601 `se=` param, cap 5 min
5. Implement `extractFilename(sasUrl)`:
   - `url.split('?')[0].split('/').pop()` → `decodeURIComponent`
6. Implement `reportPptx(url, filename)`:
   - Guard `if (reported) return; reported = true`
   - `chrome.runtime.sendMessage({ action: 'pptxDetected', url, filename, frameUrl: location.href }).catch(...)`
7. Implement `setupObserver()`:
   - `new MutationObserver(callback)` on `document.body`
   - config `{ subtree: true, childList: true, characterData: true }`
   - auto-disconnect after first success OR 10s timeout
   - `setTimeout(() => observer.disconnect(), 10000)`
8. Main init: `if (!scanForPptx()) setupObserver()`

---

## Todo

- [ ] Create `content/pptx-scanner.js`
- [ ] Verify `document.documentElement.outerHTML` accessible in isolated world content script (it is, standard DOM API)
- [ ] Handle edge case: `se=` value already URL-encoded in `se=2026-06-12T02%3A24%3A32Z`
- [ ] Handle edge case: no `se=` param → use 115s fallback TTL
- [ ] Handle edge case: double-decode throws (malformed URL) → try-catch, return null
- [ ] Verify sendMessage catch for when no background listener (page without extension context)

---

## Success Criteria

- Script detects Office Online Viewer URL in `playerFrame` outerHTML
- SAS URL fully decoded (no remaining `%25`)
- Expiry parsed correctly: `2026-06-12T02:24:32Z` → Unix ms, capped at 5 min
- Filename extracted: `day12-cloud-services.pptx`
- `chrome.runtime.sendMessage` called once per PPTX load (no duplicate)
- MutationObserver disconnects after success or 10s timeout
- No console errors on non-PPTX pages (graceful no-op)

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| URL in outerHTML but double-encoded differently | Medium | High | Try decode once, check if URL valid, retry decode twice |
| MutationObserver fires before URL fully written | Low | Medium | Full scan on each mutation callback |
| Extension not loaded in playerFrame context | Low | High | Covered by `all_frames: true` in manifest |
| Double-report from observer + initial scan race | Medium | Low | `reported` flag prevents duplicate sends |

---

## Security Considerations

- SAS URL contains Azure signature — do NOT log full URL; truncate at 100 chars in console
- `chrome.runtime.sendMessage` is extension-internal — not exposed to page
- No `postMessage` to page world (unlike injected.js) — direct sendMessage path more secure
- Validate that extracted URL starts with `https://` before sending

---

## Next Steps

After Phase 01: → Phase 02 (background handler) can process `pptxDetected` messages
