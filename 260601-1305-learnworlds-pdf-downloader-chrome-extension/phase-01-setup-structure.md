---
phase: 1
title: Setup & Structure
status: completed
priority: P1
effort: 1.5h
dependencies: []
---

# Phase 1: Setup & Structure

## Overview

Create the complete extension folder layout, write `manifest.json`, and verify the unpacked extension loads in Chrome without errors. No functionality yet — just the skeleton with correct permissions declared.

## Context Links

- [LearnWorlds technical analysis](../docs/LearnWorlds-PDF-Downloader.md)

## Requirements

- Functional: Chrome can load the extension without errors from `chrome://extensions`
- Non-functional: All files ≤200 lines, kebab-case filenames, no build tool

## Architecture

```
learnworlds-pdf-downloader/   ← project root
├── manifest.json             ← MV3 entry point
├── background.js             ← Service Worker (empty stub)
├── content/
│   ├── detector.js           ← Content script stub
│   └── injected.js           ← Page-context injected script stub
├── popup/
│   ├── popup.html
│   ├── popup.js              ← stub
│   └── popup.css
├── options/
│   ├── options.html
│   └── options.js            ← stub
└── icons/
    ├── icon-16.png           ← placeholder (can use any 16x16 PNG)
    ├── icon-48.png
    └── icon-128.png
```

## Related Code Files

- Create: `manifest.json`
- Create: `background.js`
- Create: `content/detector.js`
- Create: `content/injected.js`
- Create: `popup/popup.html`
- Create: `popup/popup.js`
- Create: `popup/popup.css`
- Create: `options/options.html`
- Create: `options/options.js`
- Create: `icons/` with placeholder PNGs

## Implementation Steps

1. **Create manifest.json** at project root:
   ```json
   {
     "manifest_version": 3,
     "name": "LearnWorlds PDF Downloader",
     "version": "1.0.0",
     "description": "Download PDF files from LearnWorlds LMS courses",
     "minimum_chrome_version": "102",
     "permissions": ["downloads", "storage", "scripting"],
     "host_permissions": ["<all_urls>"],
     "background": {
       "service_worker": "background.js"
     },
     "content_scripts": [
       {
         "matches": ["<all_urls>"],
         "all_frames": true,
         "run_at": "document_idle",
         "js": ["content/detector.js"]
       }
     ],
     "action": {
       "default_popup": "popup/popup.html",
       "default_icon": {
         "16": "icons/icon-16.png",
         "48": "icons/icon-48.png",
         "128": "icons/icon-128.png"
       }
     },
     "options_page": "options/options.html",
     "web_accessible_resources": [
       {
         "resources": ["content/injected.js"],
         "matches": [
           "*://*.learnworlds.com/*",
           "*://*.vinuni.edu.vn/*"
         ]
       }
     ],
     "content_security_policy": {
       "extension_pages": "script-src 'self'; object-src 'none';"
     },
     "icons": {
       "16": "icons/icon-16.png",
       "48": "icons/icon-48.png",
       "128": "icons/icon-128.png"
     }
   }
   ```

2. **Create `background.js`** — empty service worker stub:
   ```js
   // Service Worker — handles PDF detection messages and downloads
   console.log('[LW-DL] Background service worker started');
   ```

3. **Create `content/detector.js`** — stub:
   ```js
   // Content script injected into all frames
   // Detects if current frame is a LearnWorlds PDF viewer and injects injected.js
   console.log('[LW-DL] Detector loaded in:', location.hostname);
   ```

4. **Create `content/injected.js`** — stub:
   ```js
   // Runs in page's MAIN world (not isolated)
   // Reads window.PDFViewerApplication.url when PDF.js initializes
   console.log('[LW-DL] Injected script running in page context');
   ```

5. **Create `popup/popup.html`**:
   ```html
   <!DOCTYPE html>
   <html lang="en">
   <head>
     <meta charset="UTF-8">
     <meta name="viewport" content="width=device-width, initial-scale=1.0">
     <title>LearnWorlds PDF Downloader</title>
     <link rel="stylesheet" href="popup.css">
   </head>
   <body>
     <div id="app">
       <h1>PDF Downloader</h1>
       <div id="pdf-list">Loading...</div>
     </div>
     <script src="popup.js"></script>
   </body>
   </html>
   ```

6. **Create `popup/popup.js`** — stub:
   ```js
   // Popup logic — reads detected PDFs and handles download requests
   document.addEventListener('DOMContentLoaded', () => {
     document.getElementById('pdf-list').textContent = 'No PDFs detected yet.';
   });
   ```

7. **Create `popup/popup.css`** — minimal stub:
   ```css
   body { width: 320px; font-family: sans-serif; padding: 8px; margin: 0; }
   h1 { font-size: 16px; }
   ```

8. **Create `options/options.html`**:
   ```html
   <!DOCTYPE html>
   <html lang="en">
   <head>
     <meta charset="UTF-8">
     <title>LearnWorlds PDF Downloader — Settings</title>
   </head>
   <body>
     <h1>Settings</h1>
     <script src="options.js"></script>
   </body>
   </html>
   ```

9. **Create `options/options.js`** — stub:
   ```js
   // Options page — domain management
   console.log('[LW-DL] Options page loaded');
   ```

10. **Generate placeholder icons** — create a simple SVG and convert to PNG at 16, 48, 128px. Use any existing PNG or create with ImageMagick:
    ```bash
    # Example: create solid colored squares as placeholders
    magick -size 16x16 xc:#4285f4 icons/icon-16.png
    magick -size 48x48 xc:#4285f4 icons/icon-48.png
    magick -size 128x128 xc:#4285f4 icons/icon-128.png
    ```
    If ImageMagick not available, download any 3 PNG files and rename them.

11. **Load in Chrome**:
    - Open `chrome://extensions`
    - Enable "Developer mode" (toggle top right)
    - Click "Load unpacked" → select project root folder
    - Confirm extension appears without errors

## Todo List

- [ ] Create manifest.json with all required permissions
- [ ] Create background.js stub
- [ ] Create content/detector.js stub
- [ ] Create content/injected.js stub
- [ ] Create popup/popup.html, popup.js, popup.css stubs
- [ ] Create options/options.html, options.js stubs
- [ ] Create icons/ directory with 3 placeholder PNGs
- [ ] Load extension in Chrome, confirm no errors in chrome://extensions

## Success Criteria

- [ ] Extension loads in Chrome without errors
- [ ] Extension icon appears in toolbar
- [ ] Clicking icon opens popup showing "No PDFs detected yet."
- [ ] No console errors in background service worker (check via Inspect → Service Worker)

## Risk Assessment

- **Icon format**: Chrome requires PNG, not SVG. Mitigation: generate PNGs in step 10.
- **host_permissions `<all_urls>`**: Chrome will warn user during install. This is necessary for domain filtering in JS. Mitigation: explain in extension description.

## Security Considerations

- `<all_urls>` in host_permissions gives the extension broad access. The content script only activates on whitelisted domains (implemented in Phase 2).
- No credentials or secrets stored in extension files.

## Next Steps

→ Phase 2: Implement detection mechanism (detector.js + injected.js)
