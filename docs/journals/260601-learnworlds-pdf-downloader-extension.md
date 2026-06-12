# LearnWorlds PDF Downloader Chrome Extension — MV3 Build Complete

**Date**: 2026-06-01 14:00
**Severity**: N/A (shipped)
**Component**: Chrome Extension (Manifest V3)
**Status**: Resolved

## What Happened

Built a complete Chrome extension from zero to shipdone in one day. Extension intercepts PDFs loaded inside LearnWorlds LMS iframes via PDF.js, displays a popup with JWT countdown timer, and downloads on click.

Full workflow: bootstrap → 3 parallel researchers → tech decision (Vanilla JS + MV3) → planning → 4-reviewer red team (28 raw findings, 15 unique) → implementation (7 phases) → code review (8/10 → 10/10 after fixes) → commit.

## The Brutal Truth

Initial designs were fundamentally broken for MV3. We shipped the **wrong approach twice** before hitting the correct one:

1. **Fetched blobs in service worker** — Chrome MV3 service workers don't have `URL.createObjectURL`. Wasted 2 hours on a dead end before realizing service workers and content scripts live in different execution contexts with no blob bridge.

2. **Timestamp suffixes in storage keys** — `pdf_${tabId}_${Date.now()}` caused duplicate popup entries because PDF.js initialization has two code paths (webviewerloaded event + polling fallback). Both fire → two storage writes → two identical entries in popup. Classic race condition hidden by lax testing.

3. **Postmessage broadcast with `'*'`** — Exposed JWT URL to every third-party script loaded on the LearnWorlds page. Red team caught this immediately. Security hole.

## Technical Details

**Critical fixes applied:**
- Service worker downloads now pass JWT URL directly to `chrome.downloads.download()` — relies on Chrome's download engine to inject session cookies automatically
- Storage key locked to `pdf_${tabId}` (no timestamp) — overwrites instead of accumulating
- Added `reported` flag mutex in injected.js — guards against double-injection from both event + polling paths
- `postMessage(location.origin)` not `'*'` — restricts JWT exposure to same-frame detector.js only
- Hard-capped `expiresAt` at `Date.now() + 300000` regardless of JWT `exp` claim — prevents token lifetime spoofing
- Set `minimum_chrome_version: "102"` — `chrome.storage.session` was introduced then; old versions would silently fail

**Red team impact:** 4 adversarial reviewers found 28 findings. After dedup: 3 Critical (all fixed), 7 High (all fixed), 4 Medium (3 fixed, 1 user-confirmed YAGNI). Zero unresolved contradictions after final consistency sweep.

## What We Tried

1. ✗ Blob serialization in service worker → Chrome MV3 limitation, killed approach
2. ✗ Timestamp-keyed storage → race condition from dual code paths, switched to tab-keyed
3. ✗ Wildcard postMessage → security exposure, locked to origin
4. ✓ Tab-keyed storage + injected flag guard + direct JWT URL download

## Root Cause Analysis

We didn't account for **two execution contexts** (service worker + content script) and **two initialization paths** (event + polling fallback) in MV3. Solo designer → no threat model review early. Red team's adversarial pass caught what unit tests missed.

## Lessons Learned

- MV3 security model is stricter than we assumed. Test assumptions about blob/URL APIs early.
- Initialization paths need explicit mutual exclusion guards, not just "should be safe."
- `Date.now()` in keys is anti-pattern when polling/events can race. Use immutable identifiers instead.
- Hard caps on token lifetime (regardless of claims) should be enforced at validation, not usage.
- Red team before code review finds architectural bugs; code review after finds implementation bugs.

## Next Steps

1. ✓ Commit: `4d8fdf3` (extension ready for deployment)
2. Publish to Chrome Web Store (owner team action)
3. Monitor for PDF.js version drift (LearnWorlds may upgrade)
4. Log all JWT interceptions server-side to detect tampering attempts
