# Phase 05 — Testing & Validation

## Context Links
- Parent plan: [plan.md](./plan.md)
- Depends on: all phases 01–04 complete
- Reference: `260601-1305-learnworlds-pdf-downloader-chrome-extension/phase-07-testing-validation.md`

---

## Overview

| Field | Value |
|-------|-------|
| Priority | P2 |
| Status | pending |
| Description | Validate PPTX detection + download flow end-to-end, regression check PDF flow, verify edge cases |

---

## Key Insights

- Extension has no automated test suite — validation is manual + console inspection
- Primary test environment: `aithucchien.vinuni.edu.vn` (LearnWorlds tenant with `playerFrame` + Office Viewer)
- SAS token TTL ~120s — each test window is narrow; prepare URL before loading
- Chrome DevTools → background service worker console is the main diagnostic tool
- Regression: existing PDF flow must be unaffected by refactor of `handlePdfDetected` → `handleFileDetected`

---

## Requirements

**Test Cases:**

| # | Test | Expected Result |
|---|------|----------------|
| T1 | Open PPTX lesson → popup | PPTX entry appears with "PPTX" badge, countdown running |
| T2 | Click Download on PPTX | File downloads as `.pptx`, correct filename |
| T3 | Wait for SAS expiry → click Download | Error: "SAS token expired. Reload the lesson..." |
| T4 | Reload page after expiry → popup | Fresh SAS entry detected, countdown reset |
| T5 | Open PDF lesson → popup | PDF entry unaffected, "PDF" badge, JWT countdown |
| T6 | Open both PDF + PPTX tabs | Mixed list in popup, correct badges |
| T7 | Open non-LW page | No detection, popup shows "No files detected" |
| T8 | Open PPTX → SPA navigate away | Old entry cleared (tab overwrite), or new entry if same tab reopened |
| T9 | MutationObserver path | Open page where HTML loads asynchronously → PPTX still detected |
| T10 | Badge count | Shows correct count combining valid PDF + PPTX |

---

## Architecture

### Test Environment Setup

1. Load unpacked extension: `chrome://extensions` → "Load unpacked" → project root
2. Open DevTools background page: click "Service Worker" link on extension card
3. Keep background console visible for `[LW-DL]` log lines

### Diagnostic Commands (DevTools console on background SW)

```javascript
// Inspect all session storage entries
chrome.storage.session.get(null, console.log)

// Manually trigger cleanup
chrome.runtime.sendMessage({ action: 'cleanupExpired' }, console.log)

// Check badge state
chrome.action.getBadgeText({}, console.log)
```

### PPTX Detection Verification

In the `playerFrame` DevTools context (switch to frame in DevTools):
```javascript
// Verify outerHTML contains Office URL
document.documentElement.outerHTML.includes('view.officeapps.live.com')

// Verify pptx-scanner.js loaded
// (look for '[LW-DL PPTX]' prefix in console)
```

---

## Related Code Files

**Read only** (no modifications in this phase):
- All modified files from phases 01–04

---

## Implementation Steps

1. Load unpacked extension from project root
2. Open background service worker DevTools console
3. Execute T1–T10 in order, noting pass/fail per case
4. For any failure: read console logs, identify which phase file to fix
5. After all pass: document results in `reports/testing-validation-pptx-upgrade-report.md`

---

## Todo

- [ ] Load extension unpacked in Chrome
- [ ] T1: PPTX detection + popup badge
- [ ] T2: PPTX download file correct
- [ ] T3: Expired SAS error message
- [ ] T4: Reload → fresh detection
- [ ] T5: PDF regression (existing flow)
- [ ] T6: Mixed PDF + PPTX list
- [ ] T7: Non-LW page no-op
- [ ] T8: SPA navigation overwrite
- [ ] T9: MutationObserver async detection
- [ ] T10: Badge count accuracy
- [ ] Write test results report to `reports/testing-validation-pptx-upgrade-report.md`

---

## Success Criteria

- All 10 test cases pass
- No regressions in PDF flow (T5)
- No console errors on non-LW pages (T7)
- background.js ≤ 230 LOC, pptx-scanner.js ≤ 200 LOC (confirm with line count)
- Extension version shows `1.1.0` in chrome://extensions

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| SAS token expires mid-test | High | Low | Prepare URL before test, work fast; T3 intentionally tests this |
| playerFrame not same-origin on other LW tenants | Medium | High | Note in docs as known limitation; test on vinuni.edu.vn first |
| MutationObserver fires too late / too early | Medium | Medium | Add 500ms delay in observer callback before re-scanning |
| chrome.downloads fails for Azure Blob URL | Low | High | Test T2 first; fallback: direct URL navigation to trigger browser download |

---

## Security Considerations

- Do not screenshot or paste full SAS URLs (contain signatures) in test reports
- Truncate URLs in reports: first 80 chars + `...`
- Test T7 confirms no false activations on non-LW pages

---

## Next Steps

All phases complete → bump version, commit with message:
`feat(extension): add PPTX slide download support via Azure SAS token detection`
