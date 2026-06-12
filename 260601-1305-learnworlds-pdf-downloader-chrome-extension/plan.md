---
title: LearnWorlds PDF Downloader Chrome Extension
description: >-
  Chrome Extension MV3 that intercepts PDF.js viewer inside LearnWorlds LMS
  iframes and provides one-click download with JWT expiry handling and
  multi-domain support
status: completed
priority: P2
branch: main
tags:
  - chrome-extension
  - pdf
  - learnworlds
  - javascript
blockedBy: []
blocks: []
created: '2026-06-01T06:06:07.134Z'
createdBy: 'ck:plan'
source: skill
---

# LearnWorlds PDF Downloader Chrome Extension

## Overview

Chrome Extension Manifest V3 that detects PDF files loaded via PDF.js inside LearnWorlds LMS iframes and lets the user download them with one click. Key challenge: PDF URLs contain short-lived JWT tokens (120s expiry) and PDF.js runs in an iframe isolated from the content script world. Solution uses a page-context injected script to capture `PDFViewerApplication.url`, relays via `postMessage` to the content script, then stores in `chrome.storage.session` for the popup to display with countdown timer.

## Phases

| Phase | Name | Status |
|-------|------|--------|
| 1 | [Setup & Structure](./phase-01-setup-structure.md) | Completed |
| 2 | [Detection Mechanism](./phase-02-detection-mechanism.md) | Completed |
| 3 | [Download Logic](./phase-03-download-logic.md) | Completed |
| 4 | [Popup UI](./phase-04-popup-ui.md) | Completed |
| 5 | [Options Page](./phase-05-options-page.md) | Completed |
| 6 | [Polish & Icons](./phase-06-polish-icons.md) | Completed |
| 7 | [Testing & Validation](./phase-07-testing-validation.md) | Completed |

## Dependencies

- Chrome browser 102+ (chrome.storage.session requires 102+; minimum_chrome_version declared in manifest)
- No npm packages or build tools required
- Reference: `docs/LearnWorlds-PDF-Downloader.md` — full technical analysis

## Red Team Review

### Session — 2026-06-01
**Findings:** 15 (14 accepted, 1 rejected)
**Severity breakdown:** 3 Critical, 7 High, 4 Medium accepted

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | URL.createObjectURL unavailable in MV3 SW | Critical | Accept | Completed |
| 2 | Unvalidated URL fetch + filename path traversal | Critical | Accept | Completed |
| 3 | chrome.storage.session requires Chrome 102+ | Critical | Accept | Completed |
| 4 | chrome.tabs.create needs tabs permission | High | Accept | Completed |
| 5 | injected.js double-injection on SPA navigation | High | Accept | Completed |
| 6 | Dual-path double-report (webviewerloaded + poll) | High | Accept | Completed |
| 7 | SW idle timeout kills message port mid-download | High | Accept (resolved by #1 fix) | Completed |
| 8 | PDFViewerApplication.url unverified | High | Accept | Phase 2 |
| 9 | web_accessible_resources uses <all_urls> | High | Accept | Phase 1 |
| 10 | Storage key Date.now() accumulates duplicates | Medium | Accept | Phase 2 |
| 11 | 5-second re-render polling races download UI | Medium | Accept | Phase 4 |
| 12 | JWT expiry spoofable via crafted payload | Medium | Accept | Phase 2 |
| 13 | cleanupExpired split contract Phase 3/Phase 6 | Medium | Accept | Phase 3 |
| 14 | Options page YAGNI | Medium | **Reject** | — (user confirmed requirement) |
| 15 | Missing CSP + escapeHtml single-quote gap | Medium | Accept | Phase 1, Phase 4 |

### Whole-Plan Consistency Sweep
- Files reread: plan.md, phase-01 through phase-07
- Decision deltas checked: 14 accepted findings
- Key reconciliations:
  - plan.md Dependencies: updated Chrome 88+ → Chrome 102+
  - Phase 1 manifest: added minimum_chrome_version, fixed web_accessible_resources, added CSP
  - Phase 2 injected.js: reported flag + pollInterval guard prevents dual-report
  - Phase 2 detector.js: idempotency guard prevents double-injection
  - Phase 2 background pdfDetected: key = pdf_${tabId}, expiresAt capped at 5 min
  - Phase 2 Step 4: added PDFViewerApplication.url verification step
  - Phase 3 handleDownload: removed fetch+blob → direct chrome.downloads.download + URL validation + filename sanitization
  - Phase 3 cleanupExpired: annotated as incomplete until Phase 6 badge call merged
  - Phase 4 popup.js: removed 5-second re-render; fixed escapeHtml
  - Phase 6 onInstalled: chrome.tabs.create → chrome.runtime.openOptionsPage()
- Unresolved contradictions: **0**
