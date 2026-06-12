---
phase: 6
title: Polish & Icons
status: completed
priority: P3
effort: 1.5h
dependencies:
  - 5
---

# Phase 6: Polish & Icons

## Overview

Generate production-quality extension icons (16, 48, 128px PNG), add a badge counter on the extension icon showing the number of detected PDFs, and finalize UX polish: installation welcome message, update the manifest with a proper icon set, and verify the extension works end-to-end on the target site.

## Context Links

- [Phase 4: Popup UI](./phase-04-popup-ui.md)

## Requirements

- Functional: extension icon badge shows count of valid (non-expired) PDFs
- Functional: badge clears when no valid PDFs exist
- Non-functional: icons are recognizable at 16px, look professional at 128px
- Non-functional: badge uses red (#ea4335) background to attract attention

## Architecture

```
background.js: badgeUpdate()
  - Called after pdfDetected + cleanupExpired
  - Counts valid (non-expired) entries in chrome.storage.session
  - chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' })
  - chrome.action.setBadgeBackgroundColor({ color: '#ea4335' })
```

## Related Code Files

- Modify: `background.js` (add badge update logic)
- Create: `icons/icon-16.png`, `icons/icon-48.png`, `icons/icon-128.png`

## Implementation Steps

### Step 1: Generate extension icons

Option A — using ImageMagick (recommended if available):
```bash
# Create a PDF download icon: blue background + white down arrow
magick -size 128x128 xc:#1a73e8 \
  -fill white -draw "roundrectangle 54,20 74,100 4,4" \
  -fill white -draw "polygon 38,70 90,70 64,100" \
  icons/icon-128.png

magick icons/icon-128.png -resize 48x48 icons/icon-48.png
magick icons/icon-128.png -resize 16x16 icons/icon-16.png
```

Option B — use an SVG and convert:
Create `icons/icon.svg`:
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="16" fill="#1a73e8"/>
  <path d="M50 20 h28 v45 h22 L64 108 L28 65 h22 z" fill="white"/>
</svg>
```
Then convert:
```bash
magick icons/icon.svg -resize 128x128 icons/icon-128.png
magick icons/icon.svg -resize 48x48 icons/icon-48.png
magick icons/icon.svg -resize 16x16 icons/icon-16.png
```

Option C — manual: download any suitable PDF/download icon PNG and crop to 16, 48, 128px.

### Step 2: Add badge counter to `background.js`

Add this function and call it from `handlePdfDetected` and `cleanupExpired`:

```js
async function updateBadge() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();

  const validCount = Object.entries(allData)
    .filter(([key, entry]) => key.startsWith('pdf_') && now <= entry.expiresAt)
    .length;

  await chrome.action.setBadgeText({ text: validCount > 0 ? String(validCount) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
}
```

Update `handlePdfDetected` to call `updateBadge()` after storing:
```js
async function handlePdfDetected(message, sender) {
  // ... existing storage logic ...
  await updateBadge();
}
```

Update `cleanupExpired` to call `updateBadge()` after removal:
```js
async function cleanupExpired() {
  // ... existing cleanup logic ...
  await updateBadge();
  return { removed: expiredKeys.length };
}
```

### Step 3: Add install event handler in `background.js`

Show a one-time notification or open options page on first install:

```js
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // Finding 4 fix: use openOptionsPage() — does NOT require "tabs" permission.
    // chrome.tabs.create() requires "tabs" permission which is not in the manifest.
    chrome.runtime.openOptionsPage();
  }
});
```

This opens the options page on first install so users can verify/add their school domain.

### Step 4: Final manifest.json review

Verify all fields are correct:
- `"name"`: "LearnWorlds PDF Downloader"
- `"version"`: "1.0.0"
- `"description"`: max 132 chars for Chrome Web Store
- All icon paths resolve to existing PNGs
- `"permissions"` only includes what's actually used

### Step 5: End-to-end smoke test

1. Reload extension in `chrome://extensions`
2. Navigate to LearnWorlds course page
3. Open a PDF unit
4. Observe: extension icon badge shows "1"
5. Click icon → popup shows PDF filename with countdown
6. Click Download → Chrome download starts → success message appears
7. Open ⚙ settings → add a custom domain → close → reopen: domain persists
8. Wait 120s → badge clears → popup shows "Expired" for the entry

## Todo List

- [ ] Generate 3 icon PNGs (16, 48, 128px)
- [ ] Add `updateBadge()` to background.js
- [ ] Call `updateBadge()` from `handlePdfDetected` and `cleanupExpired`
- [ ] Add `onInstalled` handler to open options page on first install
- [ ] Full manifest.json review
- [ ] End-to-end smoke test on real LearnWorlds page

## Success Criteria

- [ ] Extension icon shows badge with PDF count when PDFs are detected
- [ ] Badge clears after all JWTs expire
- [ ] Icons are clear and recognizable at all 3 sizes
- [ ] Options page opens automatically on first install

## Risk Assessment

- **ImageMagick not installed**: Use Option C (manual icon) as fallback.
- **Badge not visible**: Ensure `chrome.action.setBadgeText` is called (not `chrome.browserAction` which is MV2).

## Security Considerations

- `onInstalled` opens options page on install — no sensitive data exposed. Low risk.

## Next Steps

→ Phase 7: Testing & Validation checklist
