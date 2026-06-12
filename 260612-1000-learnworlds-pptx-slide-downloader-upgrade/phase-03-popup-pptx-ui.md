# Phase 03 — Popup UI Extension

## Context Links
- Parent plan: [plan.md](./plan.md)
- Depends on: [phase-02-background-pptx-handler.md](./phase-02-background-pptx-handler.md)
- Source files: `popup/popup.js`, `popup/popup.html`, `popup/popup.css`

---

## Overview

| Field | Value |
|-------|-------|
| Priority | P2 |
| Status | completed |
| Description | Extend popup để hiển thị mixed list PDF + PPTX với type badge, countdown, và download button cho mỗi loại |

---

## Key Insights

- `getFileList` (background) trả về `{ pdfs: [...] }` với `fileType` field — popup.js chỉ cần render thêm type badge
- Existing countdown/download/expiry logic tái sử dụng nguyên vẹn
- Empty state message cần update: "No PDFs detected" → "No files detected"
- Error messages từ background cần phân biệt PDF ("JWT expired") vs PPTX ("SAS token expired")
- popup.js hiện ~120 LOC, thêm ~20 LOC → ~140 LOC (within 200 limit)
- **Security**: All user-visible strings (filename, type) go through `escapeHtml()` — existing pattern in popup.js. Type badge uses hardcoded string from `fileType` field (only "pdf"/"pptx"), safe as CSS class name.

---

## Requirements

**Functional:**
- Render PPTX entries trong cùng danh sách với PDF
- Hiển thị type badge: "PDF" hoặc "PPTX" next to filename
- Countdown timer hoạt động giống nhau cho cả hai loại
- Download button trigger `downloadPdf` action (giữ nguyên action name)
- Empty state: "No files detected on this tab"
- Expired error message phân biệt PDF vs PPTX

**Non-functional:**
- popup.js ≤ 200 LOC
- No new dependencies
- Existing PDF UX không đổi

---

## Architecture

### popup.js Changes

**Type badge in file item render** — `fileType` is storage-derived ("pdf" or "pptx"), sanitized via CSS class only; displayed text is hardcoded uppercase:
```javascript
// Safe: fileType is only ever "pdf" or "pptx" from storage key prefix
const safeType = file.fileType === 'pptx' ? 'pptx' : 'pdf';
const badgeEl = document.createElement('span');
badgeEl.className = 'type-badge type-' + safeType;
badgeEl.textContent = safeType.toUpperCase(); // textContent, no innerHTML
```

**Empty state text update:**
```javascript
// Change existing string literal only
'No files detected on this tab.'
```

**Expired error message** (in download response handler):
```javascript
if (resp.error === 'expired') {
  const msg = safeType === 'pptx'
    ? 'SAS token expired. Reload the lesson and try again.'
    : 'JWT token expired. Reopen the PDF unit and try again.';
  // msg is a hardcoded string — safe to set as textContent
}
```

### popup.html Changes

Update heading: "LearnWorlds Downloader" (drop "PDF" qualifier)

### popup.css Changes

Add type badge styles:
```css
.type-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 3px;
  margin-right: 6px;
}
.type-pdf  { background: #ea4335; color: #fff; }
.type-pptx { background: #d24726; color: #fff; }
```

---

## Related Code Files

**Modify:**
- `popup/popup.js` — add type badge via `document.createElement`, update empty/error messages
- `popup/popup.html` — update heading text
- `popup/popup.css` — add `.type-badge`, `.type-pdf`, `.type-pptx` styles

---

## Implementation Steps

1. In `popup.js`: add `fileType` badge element using `document.createElement` + `textContent`
2. Pass `fileType` through the render function (already in entry from background response)
3. Update empty state string literal
4. Update expired error message: check `file.fileType` for pptx-specific wording
5. In `popup.html`: update `<h1>` heading text to "LearnWorlds Downloader"
6. In `popup.css`: add `.type-badge`, `.type-pdf`, `.type-pptx` rules

---

## Todo

- [ ] Add `fileType` badge element (createElement + textContent) to file item render
- [ ] Update empty state message string
- [ ] Update expired error message (PDF vs PPTX wording)
- [ ] Update popup.html title/heading
- [ ] Add badge CSS rules to popup.css
- [ ] Add fallback: if `fileType` undefined → infer from `storageKey.startsWith('pdf_')`
- [ ] Visual check: badge legible at popup width (~360px)

---

## Success Criteria

- PPTX entry appears in popup with "PPTX" badge
- PDF entry shows "PDF" badge
- Countdown timer correct for PPTX (SAS expiry)
- Download button works for PPTX entry
- Empty state: "No files detected on this tab"
- Expired PPTX: "SAS token expired. Reload the lesson and try again."

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| `fileType` undefined for old PDF entries in session | Low | Low | Fallback: infer from `storageKey.startsWith('pdf_')` |
| Badge overflows narrow popup | Low | Low | CSS: `white-space: nowrap`, font-size 10px |

---

## Security Considerations

- All filename display uses existing `escapeHtml()` — no XSS risk
- `fileType` used only for CSS class and hardcoded badge text — never inserted as raw HTML
- Error messages are hardcoded string literals — safe as `textContent`
- No `innerHTML` usage for dynamic content in this phase

---

## Next Steps

After Phase 03: → Phase 04 (manifest + config)
