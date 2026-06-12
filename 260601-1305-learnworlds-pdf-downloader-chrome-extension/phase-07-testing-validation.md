---
phase: 7
title: Testing & Validation
status: completed
priority: P2
effort: 2h
dependencies:
  - 6
---

# Phase 7: Testing & Validation

## Overview

Manual testing checklist covering the golden path, edge cases, error scenarios, and domain filtering behavior. Chrome extensions cannot be automatically unit-tested easily — this phase is a structured manual QA pass. Document any bugs found, with steps to reproduce, and fix before marking complete.

## Context Links

- [Phase 2: Detection Mechanism](./phase-02-detection-mechanism.md)
- [Phase 3: Download Logic](./phase-03-download-logic.md)
- [LearnWorlds technical analysis](../docs/LearnWorlds-PDF-Downloader.md)

## Requirements

- Functional: all golden path scenarios pass
- Functional: all error paths return clear user-facing messages
- Non-functional: no JS errors in any extension context (service worker, popup, options, content script)

## Test Scenarios

### Group 1: Golden Path

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| G1 | Basic download | Open course → click PDF unit → wait for load → click extension → click Download | File downloads to Chrome Downloads folder |
| G2 | Multiple PDFs | Open 2-3 different PDF units → open popup | All 3 appear in list with countdown timers |
| G3 | Correct filename | Download PDF | Downloaded filename matches original (e.g. `1-AICB_Ngày_1.pdf`) |
| G4 | Badge counter | Open 2 PDFs → check extension icon | Badge shows "2" |
| G5 | Download from popup | Popup shows item → click Download → success message | "✓ Saved: <filename>" appears |

### Group 2: JWT / Timing

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| T1 | Countdown accuracy | Open PDF → open popup | Countdown matches JWT expiry within ±2s |
| T2 | Expiry warning | Wait until <30s remaining | Timer turns yellow/orange |
| T3 | JWT expired | Wait 120s+ → try download | Error: "JWT token expired. Reopen the PDF unit" |
| T4 | Badge clears on expiry | Wait 120s after all detections | Badge clears (no number) |
| T5 | Re-open refreshes JWT | Open PDF → wait 121s → click PDF unit again → open popup | New entry appears with fresh 120s countdown |

### Group 3: Domain Filtering

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| D1 | Non-LearnWorlds domain | Navigate to google.com | No injected.js request in Network tab |
| D2 | Custom domain | Add `myschool.example.com` in settings → navigate to that domain with PDF.js | Detection triggers normally |
| D3 | Remove domain | Remove `vinuni.edu.vn` in settings → reload page | No detection on vinuni.edu.vn |
| D4 | Wildcard domain | Add `*.myschool.edu` → navigate to sub1.myschool.edu | Detection triggers |

### Group 4: Error Handling

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| E1 | No PDF open | Open popup with no PDFs detected | "No PDFs detected. Open a PDF unit." empty state |
| E2 | Logout during download | Log out of LearnWorlds → try download | Error: "JWT expired on server. Reopen the PDF unit." |
| E3 | Network offline | Disconnect network → try download | Error: "Network error: Failed to fetch" |
| E4 | PDF not found | Corrupt URL (edit manually in DevTools) → download | Error: "HTTP 404: Not Found" |

### Group 5: Settings / Options

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| S1 | Default domains | Fresh install → open options | `learnworlds.com` and `vinuni.edu.vn` present |
| S2 | Persist across restarts | Add domain → close Chrome → reopen | Domain still present |
| S3 | Invalid domain validation | Type "http://example.com" → Add | Error: "Invalid domain format" |
| S4 | Duplicate prevention | Add existing domain → Add | Error: "Domain already in list" |
| S5 | Reset to defaults | Add custom domain → Reset → confirm | Only 2 defaults remain |

### Group 6: Extension Management

| # | Scenario | Steps | Expected |
|---|----------|-------|---------|
| M1 | Reload extension | Modify any file → Reload in chrome://extensions | Works without errors |
| M2 | Re-open popup | Close and reopen popup | State refreshes from storage |
| M3 | Multiple tabs | Open LearnWorlds in 2 tabs → open PDFs in both | Both PDFs appear in popup list |
| M4 | Incognito mode | (Optional) Enable extension for incognito → test | Depends on user permission — document behavior |

## How to Run Tests

1. Open Chrome with the extension loaded
2. Open DevTools → keep open across all test steps
3. Check these consoles for errors:
   - **Service Worker**: `chrome://extensions` → "Inspect" on the extension
   - **Popup**: Right-click extension icon → Inspect popup
   - **Options**: Open options page → F12
   - **Content Script**: DevTools on the LearnWorlds page tab
4. Note any errors, reproduce them, fix them before marking the phase done

## Debugging Commands (in service worker console)

```js
// Check all stored PDFs
await chrome.storage.session.get(null)

// Check allowed domains
await chrome.storage.sync.get(null)

// Manually trigger cleanup
await chrome.runtime.sendMessage({action: 'cleanupExpired'})

// List PDFs
await chrome.runtime.sendMessage({action: 'getPdfList'})
```

## Todo List

- [ ] Run Group 1 (Golden Path) — all 5 scenarios
- [ ] Run Group 2 (JWT/Timing) — all 5 scenarios
- [ ] Run Group 3 (Domain Filtering) — all 4 scenarios
- [ ] Run Group 4 (Error Handling) — all 4 scenarios
- [ ] Run Group 5 (Settings/Options) — all 5 scenarios
- [ ] Run Group 6 (Extension Management) — scenarios M1–M3
- [ ] Fix all failures found
- [ ] Re-run failed scenarios after fixes
- [ ] Zero JS errors in all extension contexts

## Success Criteria

- [ ] All golden path scenarios (G1–G5) pass
- [ ] JWT expiry handled gracefully (T3 shows correct error)
- [ ] Domain filtering works (D1: no injection on google.com)
- [ ] Empty state shows when no PDFs detected
- [ ] No console errors in any extension context

## Risk Assessment

- **LearnWorlds test account needed**: Must have access to a real LearnWorlds course with PDF units to run these tests. If only using staging/demo, some PDFs may not have live JWT tokens.
- **120s timer test (T3)**: Requires waiting 2 minutes. Mark as deferred if time-constrained.

## Security Considerations

- Run D1 to verify extension doesn't activate on non-whitelisted sites — this is the primary privacy concern.
- Verify no JWT URLs appear in browser History or localStorage after download.

## Next Steps

After all tests pass:
1. Run `/ck:journal` to write session journal
2. Consider packaging for Chrome Web Store (optional, requires developer account)
3. Create `.zip` of extension for manual sharing:
   ```bash
   zip -r learnworlds-pdf-downloader.zip . --exclude "*.git*" --exclude "*.md" --exclude "plans/*"
   ```
