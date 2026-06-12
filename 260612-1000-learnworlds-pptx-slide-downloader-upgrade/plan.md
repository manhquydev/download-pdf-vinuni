---
title: "LearnWorlds PPTX Slide Downloader — Extension Upgrade"
description: "Nâng cấp extension hiện tại (PDF) để hỗ trợ tải PPTX slide qua Azure Blob SAS token từ Microsoft Office Online Viewer"
status: pending
priority: P2
effort: 5h
branch: main
tags:
  - chrome-extension
  - pptx
  - learnworlds
  - azure-sas
  - upgrade
created: "2026-06-12"
---

# LearnWorlds PPTX Slide Downloader — Extension Upgrade

## Overview

Extension v1.0 hiện chỉ tải PDF (via PDF.js + JWT). Upgrade thêm khả năng phát hiện và tải file **PPTX** được phân phối qua Microsoft Office Online Viewer với **Azure Blob Storage SAS token** (~120s expiry).

Tài liệu kỹ thuật nguồn: `docs/huong-dan-ky-thuat-tai-slide-learnworlds.md`

---

## Phases

| Phase | Name | Status | Effort |
|-------|------|--------|--------|
| 1 | [PPTX Scanner Content Script](./phase-01-pptx-scanner-content-script.md) | completed | 1.5h |
| 2 | [Background Handler Extension](./phase-02-background-pptx-handler.md) | completed | 1h |
| 3 | [Popup UI Extension](./phase-03-popup-pptx-ui.md) | completed | 1h |
| 4 | [Manifest & Config Updates](./phase-04-manifest-config-updates.md) | completed | 0.5h |
| 5 | [Testing & Validation](./phase-05-testing-validation.md) | pending | 1h |

---

## Key Architecture Decision

**Separate `content/pptx-scanner.js`** (not inline in detector.js):
- Isolates PPTX logic, keeps both files ≤200 LOC
- detector.js loads it the same way it loads injected.js (via `<script>` tag into isolated world)
- Wait — pptx-scanner.js does NOT need MAIN world; runs in isolated world, reads outerHTML
- Actually pptx-scanner is NOT injected at all — it's a **second content script** registered in manifest.json, OR its logic is invoked directly from detector.js

**Final decision:** PPTX scan logic extracted to `content/pptx-scanner.js` loaded as a **separate content_scripts entry** in manifest.json. Simpler than dynamic injection.

---

## Files to Touch

| File | Action |
|------|--------|
| `content/pptx-scanner.js` | **Create** — PPTX detection + SAS parsing |
| `background.js` | **Modify** — add pptxDetected handler, extend badge |
| `popup/popup.js` | **Modify** — render mixed PDF+PPTX list |
| `popup/popup.html` | **Modify** — add type label |
| `manifest.json` | **Modify** — add pptx-scanner.js content script |

---

## Dependencies

- Research: `research/researcher-01-pptx-detection-sas-token.md`
- Architecture: `research/researcher-02-extension-upgrade-architecture.md`
- Prior plan: `260601-1305-learnworlds-pdf-downloader-chrome-extension/plan.md`
