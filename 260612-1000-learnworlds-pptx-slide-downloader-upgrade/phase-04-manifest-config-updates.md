# Phase 04 — Manifest & Config Updates

## Context Links
- Parent plan: [plan.md](./plan.md)
- Depends on: [phase-01-pptx-scanner-content-script.md](./phase-01-pptx-scanner-content-script.md)
- Source file: `manifest.json`

---

## Overview

| Field | Value |
|-------|-------|
| Priority | P1 — gates pptx-scanner.js loading |
| Status | completed |
| Description | Thêm `content/pptx-scanner.js` vào `content_scripts` trong manifest.json, cập nhật version, không thay đổi permissions |

---

## Key Insights

- `pptx-scanner.js` chạy trong **isolated world** — không cần `web_accessible_resources` entry (chỉ `injected.js` mới cần vì nó inject vào MAIN world)
- `host_permissions: ["<all_urls>"]` đã đủ — không cần thêm gì cho Azure Blob domain
- `permissions` hiện tại (`downloads`, `storage`, `scripting`) đủ cho PPTX flow
- Version bump từ `1.0.0` → `1.1.0` (minor feature addition)
- `pptx-scanner.js` nên có `all_frames: true` để chạy trong `playerFrame` iframe

---

## Requirements

**Functional:**
- `content/pptx-scanner.js` registered trong `content_scripts` với `all_frames: true`
- Chạy tại `document_idle` (same as detector.js)
- Matches: `<all_urls>` (domain filtering handled in script itself, same as detector.js)

**Non-functional:**
- manifest.json ≤ 50 LOC (currently ~46)
- No new permissions requested (avoid Chrome Web Store review delay)

---

## Architecture

### manifest.json Diff

```diff
  "version": "1.0.0",
+ "version": "1.1.0",

  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "all_frames": true,
      "run_at": "document_idle",
      "js": ["content/detector.js"]
    },
+   {
+     "matches": ["<all_urls>"],
+     "all_frames": true,
+     "run_at": "document_idle",
+     "js": ["content/pptx-scanner.js"]
+   }
  ],
```

### Why Separate content_scripts Entry (not combined with detector.js)

- Separation of concerns: detector.js owns PDF detection, pptx-scanner.js owns PPTX detection
- Allows independent future changes without conflict
- If combined into one `js` array entry, both scripts share the same frame context — acceptable but less clear

---

## Related Code Files

**Modify:**
- `manifest.json` — add content_scripts entry, bump version

---

## Implementation Steps

1. Open `manifest.json`
2. Bump `"version"` from `"1.0.0"` → `"1.1.0"`
3. Add second `content_scripts` entry for `content/pptx-scanner.js`
4. Verify: no new permissions added, no `web_accessible_resources` changes needed

---

## Todo

- [ ] Bump version to `1.1.0`
- [ ] Add pptx-scanner.js content_scripts entry (`all_frames: true`, `document_idle`, `<all_urls>`)
- [ ] Confirm `web_accessible_resources` unchanged (injected.js only, pptx-scanner.js not needed there)
- [ ] Confirm no new permissions needed

---

## Success Criteria

- `pptx-scanner.js` loads in all frames on allowed LearnWorlds domains
- Extension loads without manifest validation errors
- No new permission prompts shown to user on update
- Version shows `1.1.0` in `chrome://extensions`

---

## Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| pptx-scanner.js runs on ALL pages (perf) | Low | Low | Script exits early (no-op) if no officeapps URL found; MutationObserver only on first scan miss |
| Manifest validation error | Low | High | JSON lint before loading; no new permission types |

---

## Security Considerations

- No new `host_permissions` — existing `<all_urls>` unchanged
- No new `web_accessible_resources` — pptx-scanner.js stays in isolated world
- No `externally_connectable` or `content_security_policy` changes needed

---

## Next Steps

After Phase 04: → Phase 05 (testing & validation)
