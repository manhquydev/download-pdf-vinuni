# Research: PPTX Detection & Azure SAS Token Handling

## Source
`docs/huong-dan-ky-thuat-tai-slide-learnworlds.md` — kỹ thuật tải PPTX từ LearnWorlds

---

## Architecture Delta: PPTX vs PDF

| Aspect | PDF (Current) | PPTX (New) |
|--------|--------------|-----------|
| Viewer | PDF.js (`PDFViewerApplication.url`) | MS Office Online Viewer (`view.officeapps.live.com`) |
| iframe | Any frame with PDF.js | `playerFrame` (same-origin với parent page) |
| Token type | JWT (`jwt=` query param, `exp` claim) | Azure SAS (`se=` param, ISO 8601 datetime) |
| Token TTL | ~120s | ~120s |
| Detection trigger | `webviewerloaded` event + poll | DOM scan / MutationObserver |
| Download URL | Direct PDF URL with JWT | Azure Blob Storage URL with SAS token |

---

## PPTX Detection Flow

### Iframe Context
- `playerFrame` là **same-origin** → content script chạy trong iframe đó có thể đọc `document.documentElement.outerHTML`
- Office Viewer iframe (`view.officeapps.live.com`) là **cross-origin** → không thể truy cập từ bên trong
- **Approach**: detector.js chạy trong `playerFrame` scan outerHTML tìm URL pattern

### URL Pattern trong outerHTML
```
https://view.officeapps.live.com/op/view.aspx?src=https%3A%2F%2Flwfiles.blob.core.windows.net%2F...
```

Regex: `/https?:\/\/[^\s"'<>\)\\]+/gi` → filter `.includes('view.officeapps.live.com')`

### SAS Token Extraction
1. Extract `src=` param từ Office Viewer URL
2. `decodeURIComponent(srcPart)` → lần 1 (bỏ `%3A` → `:`, `%2F` → `/`)
3. Nếu còn `%` → decode lần 2 (xử lý double-encode `%25`)
4. Kết quả: `https://lwfiles.blob.core.windows.net/{tenant}-private/attachments/{file}.pptx?sv=...&se=...&sig=...`

### SAS Expiry Parsing
```javascript
const seMatch = url.match(/[?&]se=([^&]+)/);
const expireTime = new Date(decodeURIComponent(seMatch[1]));
// ISO 8601: "2026-06-12T02:24:32Z"
expiresAt = Math.min(expireTime.getTime(), Date.now() + 300000); // cap 5 min
```

---

## Timing / Detection Challenges

| Challenge | Solution |
|-----------|----------|
| URL not yet in DOM when script runs | MutationObserver on `document.body` + initial check |
| SPA navigation reloads iframe | `all_frames: true` already handles re-injection |
| Double-detection if observer fires multiple times | Reported flag (same as injected.js pattern) |
| Office URL not always present (non-PPTX slides) | Graceful no-op if no URL found |

### Recommended Approach
1. Chạy initial scan ngay khi `document_idle`
2. Nếu không tìm thấy → set MutationObserver (subtree, childList, characterData) với timeout 10s
3. Khi tìm thấy → report + disconnect observer

---

## Filename Extraction
URL path dạng: `/.../attachments/day12-cloud-services.pptx?sv=...`
```javascript
const base = url.split('?')[0];
const parts = base.split('/');
filename = decodeURIComponent(parts[parts.length - 1]); // "day12-cloud-services.pptx"
```

---

## Download Strategy
- SAS token embedded in URL → `chrome.downloads.download({ url })` works like PDF
- **No fetch+blob needed** — Azure Blob Storage handles CORS for `chrome-extension://` origins? 
  - Potentially blocked: `view.officeapps.live.com` is cross-origin viewer
  - Direct blob URL (`lwfiles.blob.core.windows.net`) — SAS token grants read, should work via chrome.downloads
  - **Unresolved**: Need to test if chrome.downloads.download works without additional headers for Azure SAS URLs

---

## Unresolved Questions
1. Does `chrome.downloads.download()` work for Azure Blob SAS URLs without auth headers? (Likely yes — SAS token in URL is self-authenticating)
2. Does Office Viewer URL appear in outerHTML BEFORE the iframe loads? Or only after? May need MutationObserver timing investigation.
3. Does the same `playerFrame` ID pattern exist on ALL LearnWorlds tenants or just VinUni?
