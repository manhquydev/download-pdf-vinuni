# Phase 02 — Background Handler Extension

## Context Links
- Parent plan: [plan.md](./plan.md)
- Depends on: [phase-01-pptx-scanner-content-script.md](./phase-01-pptx-scanner-content-script.md)
- Source file: `background.js` (~180 LOC currently)
- Architecture research: `research/researcher-02-extension-upgrade-architecture.md`

---

## Overview

| Field | Value |
|-------|-------|
| Priority | P1 — required for PPTX download flow |
| Status | completed |
| Description | Extend `background.js` to handle `pptxDetected` messages, store PPTX entries with SAS expiry, extend badge to count both PDF and PPTX, extend download handler for `.pptx` files |

---

## Key Insights

- `handlePdfDetected` và `handlePptxDetected` có cùng pattern — storage key, expiry, badge. Có thể refactor thành `handleFileDetected(message, sender, fileType)`.
- `updateBadge()` hiện count `pdf_*` keys — extend to count cả `pptx_*` keys.
- `handleDownload()` already generic (reads `entry.url`, `entry.filename`) — chỉ cần extend filename sanitization cho `.pptx`.
- `getPdfList()` rename thành `getFileList()` để trả về cả hai loại — message action `getPdfList` giữ nguyên để backward compatible với popup.
- SAS token không có signature verification — chỉ parse `se=` param (ISO 8601), không cần base64 decode như JWT.
- Azure Blob SAS URL domain: `lwfiles.blob.core.windows.net` — cần thêm vào download domain validation.

---

## Requirements

**Functional:**
- Handle `pptxDetected` action message từ `pptx-scanner.js`
- Store entry với key `pptx_${tabId}` trong `chrome.storage.session`
- Parse SAS expiry từ `se=` param (ISO 8601 string), cap 5 min
- `updateBadge()` count cả `pdf_*` + `pptx_*` valid entries
- `handleDownload()` accept `.pptx` filenames (sanitize, auto-add ext if missing)
- `getPdfList()` → `getFileList()` internally returns mixed list with `fileType` field
- Validate Azure Blob URL domain (`lwfiles.blob.core.windows.net`) in download handler

**Non-functional:**
- background.js ≤ 230 LOC after changes
- No breaking changes to existing PDF flow
- Existing message API (`getPdfList`, `downloadPdf`, `cleanupExpired`) unchanged

---

## Architecture

### Message Router Extension

```javascript
// Add to onMessage handler:
if (message.action === 'pptxDetected') {
  handleFileDetected(message, sender, 'pptx');
  return false;
}
```

### Unified handleFileDetected

Refactor `handlePdfDetected` → `handleFileDetected(message, sender, fileType)`:
```javascript
async function handleFileDetected(message, sender, fileType) {
  const { url, filename } = message;
  if (!url) return;

  let expiresAt;
  if (fileType === 'pdf') {
    expiresAt = parsePdfExpiry(url);      // existing JWT logic
  } else {
    expiresAt = parseSasExpiry(url);      // new SAS logic
  }

  const tabId = sender.tab?.id;
  const key = `${fileType}_${tabId}`;    // "pdf_42" or "pptx_42"
  const entry = { url, filename, expiresAt, tabId, detectedAt: Date.now(), fileType };
  await chrome.storage.session.set({ [key]: entry });
  await updateBadge();
}
```

### parseSasExpiry (new function)

```javascript
function parseSasExpiry(sasUrl) {
  try {
    const seMatch = sasUrl.match(/[?&]se=([^&]+)/);
    if (!seMatch) return Date.now() + 115000;
    const expireTime = new Date(decodeURIComponent(seMatch[1]));
    if (isNaN(expireTime.getTime())) return Date.now() + 115000;
    return Math.min(expireTime.getTime(), Date.now() + 300000);
  } catch {
    return Date.now() + 115000;
  }
}
```

### updateBadge Extension

```javascript
const validCount = Object.entries(allData)
  .filter(([key, entry]) =>
    (key.startsWith('pdf_') || key.startsWith('pptx_')) &&
    now <= entry.expiresAt
  ).length;
```

### handleDownload Extension

Filename sanitization — add `.pptx` branch:
```javascript
const rawName = entry.filename || (entry.fileType === 'pptx' ? 'document.pptx' : 'document.pdf');
let safeFilename = rawName.replace(/[/\\]/g, '_').replace(/\.\./g, '_').replace(/^\./, '_');
const ext = entry.fileType === 'pptx' ? '.pptx' : '.pdf';
if (!safeFilename.toLowerCase().endsWith(ext)) safeFilename += ext;
```

Domain validation — add Azure Blob Storage:
```javascript
// In domain allowlist check, also allow lwfiles.blob.core.windows.net for PPTX
const AZURE_BLOB_DOMAIN = 'lwfiles.blob.core.windows.net';
const isAzureBlob = parsed.hostname === AZURE_BLOB_DOMAIN;
const isAllowed = allowedDomains.some(d => matchesDomain(parsed.hostname, d)) || isAzureBlob;
```

### getFileList (rename from getPdfList internally)

```javascript
async function getFileList() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();
  const files = Object.entries(allData)
    .filter(([key]) => key.startsWith('pdf_') || key.startsWith('pptx_'))
    .map(([key, entry]) => ({
      storageKey: key,
      filename: entry.filename,
      expiresAt: entry.expiresAt,
      isExpired: now > entry.expiresAt,
      secondsLeft: Math.max(0, Math.round((entry.expiresAt - now) / 1000)),
      detectedAt: entry.detectedAt,
      fileType: entry.fileType || (key.startsWith('pdf_') ? 'pdf' : 'pptx'),
    }))
    .sort((a, b) => b.detectedAt - a.detectedAt);
  return { pdfs: files }; // keep key "pdfs" for popup backward compat
}
```

---

## Related Code Files

**Modify:**
- `background.js` — all changes above

---

## Implementation Steps

1. Extract `parsePdfExpiry(url)` function from existing `handlePdfDetected` JWT logic
2. Add `parseSasExpiry(sasUrl)` function (new)
3. Rename `handlePdfDetected` → `handleFileDetected(message, sender, fileType)`
4. Update message router: add `pptxDetected` action → `handleFileDetected(..., 'pptx')`
5. Rename `getPdfList` function body → `getFileList`, keep response key `{ pdfs: files }`
6. Extend `updateBadge` filter to include `pptx_*` keys
7. Extend `handleDownload` filename sanitization for `.pptx`
8. Add `AZURE_BLOB_DOMAIN` constant + domain check in `handleDownload`
9. Extend `cleanupExpired` filter to include `pptx_*` keys

---

## Todo

- [ ] Extract `parsePdfExpiry()` from `handlePdfDetected`
- [ ] Add `parseSasExpiry()` with ISO 8601 parse + cap
- [ ] Refactor `handlePdfDetected` → `handleFileDetected(message, sender, fileType)`
- [ ] Add `pptxDetected` branch in `onMessage` router
- [ ] Extend `updateBadge` to count `pptx_*`
- [ ] Extend `cleanupExpired` to remove expired `pptx_*`
- [ ] Extend `handleDownload` filename logic for `.pptx`
- [ ] Add Azure Blob Storage domain to download validation
- [ ] Extend `getFileList` to include `pptx_*` entries with `fileType` field
- [ ] Verify background.js stays ≤ 230 LOC

---

## Success Criteria

- `pptxDetected` message stores entry `pptx_${tabId}` in session storage
- SAS expiry parsed correctly from ISO 8601 `se=` param
- Badge shows combined count of valid PDF + PPTX entries
- Download of `.pptx` file via `chrome.downloads.download` succeeds (SAS URL self-authenticating)
- Expired PPTX entries cleaned up by `cleanupExpired`
- Existing PDF flow completely unaffected

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| Azure SAS URL blocked by chrome.downloads (CORS) | Low | High | SAS URLs are self-authenticating; no cookies needed |
| ISO 8601 parse fails in some timezone formats | Low | Medium | `isNaN()` check + fallback to 115s TTL |
| Refactor introduces regression in PDF path | Medium | High | Keep PDF path identical, only extract to shared function |
| background.js exceeds 230 LOC | Low | Low | Extract parsers to top; current 180 + ~50 = 230 |

---

## Security Considerations

- Azure Blob SAS URL is self-authenticating — no session cookies needed; `chrome.downloads.download` passes URL directly
- `AZURE_BLOB_DOMAIN` hardcoded constant prevents SSRF to arbitrary blob storage tenants via crafted PPTX URL
- SAS token signature not verified (same as JWT approach — extension trusts LearnWorlds server) — SAS token expiry cap guards against long-lived tokens
- Do NOT log full SAS URL (contains signature) — truncate to first 100 chars in console.log

---

## Next Steps

After Phase 02: → Phase 03 (popup UI) can render mixed file list with `fileType` field
