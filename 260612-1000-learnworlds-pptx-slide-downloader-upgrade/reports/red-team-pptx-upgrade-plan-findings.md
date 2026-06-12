# Red Team Review — PPTX Upgrade Plan

**Date:** 2026-06-12  
**Plan reviewed:** `260612-1000-learnworlds-pptx-slide-downloader-upgrade/`  
**Reviewer perspective:** Adversarial — find flaws before implementation

---

## Findings Summary

| # | Finding | Severity | Phase | Status |
|---|---------|----------|-------|--------|
| F1 | `match_about_blank` missing — content script won't inject into empty-src iframe | **Critical** | 01, 04 | Open |
| F2 | Alternative safer approach: parent-frame access to `iframe.contentWindow` not considered | **Critical** | 01 | Open |
| F3 | Double-decode corrupts Azure SAS signature — wrong decode strategy | **High** | 01, 02 | Open |
| F4 | MutationObserver targets wrong document — should watch parent page for `playerFrame` appearance | **High** | 01 | Open |
| F5 | `AZURE_BLOB_DOMAIN` hardcoded — unvalidated assumption about LearnWorlds storage tenant | **Medium** | 02 | Open |
| F6 | pptx-scanner.js + MutationObserver runs on every frame on every page (no early domain exit) | **Medium** | 01, 04 | Open |
| F7 | Manifest `matches: ["<all_urls>"]` for pptx-scanner should be restricted to LW domains | **Medium** | 04 | Open |
| F8 | `characterData: true` in MutationObserver config — unnecessary overhead | Low | 01 | Open |
| F9 | plan.md self-contradiction on pptx-scanner.js injection model | Low | plan.md | Open |

---

## Detailed Findings

### F1 — Critical: `match_about_blank` Missing for Empty-src Iframe

**The assumption:** "pptx-scanner.js (all_frames: true) runs inside `playerFrame` iframe"

**What actually happens:**  
The technical doc explicitly states `iframe.src` is `""` (empty string). Iframes with empty or absent `src` navigate to `about:blank` (same-origin context). Chrome MV3 content scripts with `all_frames: true` do **NOT** inject into `about:blank` frames unless `"match_about_blank": true` is present in the content_scripts manifest entry.

Without this flag, pptx-scanner.js is silently never injected into `playerFrame`. The entire Phase 01 approach fails at runtime with no error — just nothing happens.

**Evidence:** Chrome Extension docs: "To inject scripts into pages when match_about_blank is not set, all_frames injects into all frames with a URL that matches the pattern." about:blank has no URL, so it never matches.

**Fix:** Add `"match_about_blank": true` to the pptx-scanner content_scripts entry in manifest.json.

---

### F2 — Critical: Safer Architecture Not Considered

**The assumption:** "pptx-scanner.js runs inside the iframe, reads its own `document.documentElement.outerHTML`"

**Better approach the plan missed:**  
The technical document's actual script runs in the **parent page context** and accesses `playerFrame.contentWindow.document`. This approach:
1. Does NOT require the iframe content script injection problem (F1)
2. Is exactly how the manual JS console script works
3. Avoids `match_about_blank` complexity entirely

**Proposed execution model:**
```javascript
// pptx-scanner.js runs in parent page (not all_frames)
// Watches for playerFrame to exist, then reads its document directly
const iframe = document.getElementById('playerFrame');
if (!iframe) return; // not a PPTX lesson page, exit
try {
  const html = iframe.contentWindow.document.documentElement.outerHTML;
  // scan html for officeapps URL...
} catch (e) {
  // cross-origin blocked (not a same-origin playerFrame) — exit
}
```

**Implication for manifest:**
- pptx-scanner.js: `all_frames: false` (parent frame only), `matches: ["*://*.learnworlds.com/*", "*://*.vinuni.edu.vn/*"]`
- No `match_about_blank` needed
- MutationObserver watches parent `document.body` for `playerFrame` element to appear

**Verdict:** Plan should adopt this architecture instead. The current approach has fragile iframe injection dependency.

---

### F3 — High: Double-Decode Corrupts Azure SAS Signature

**Current plan (Phase 01 `extractSasUrl`):**
```javascript
let url = decodeURIComponent(srcMatch[1]);
if (url.includes('%')) url = decodeURIComponent(url);  // ← BUG
```

**Why it's wrong:**  
After first decode, the SAS `sig=` parameter contains a base64url signature. Base64 uses `+`, `/`, `=` which when URL-encoded appear as `%2B`, `%2F`, `%3D`. After first decode these become `+`, `/`, `=`. But the condition `url.includes('%')` checks if ANY `%` remains — and `%` can exist in the fully-decoded URL as a literal character in the query string or as remaining encoded chars.

If the sig happens to have `%25` (literal `%` in signature, encoded as `%25`), the second decode of the ENTIRE URL will try to decode ALL remaining `%XX` sequences in the sig — corrupting the signature.

**Technical doc's correct approach:**
```javascript
const decodedOnce = decodeURIComponent(srcPart);
const decodedTwice = decodedOnce.replace(/%25/gi, '%');  // only fix double-encoded %
const pptxURL = decodeURIComponent(decodedTwice);
```

This specifically targets `%25` → `%` (the only double-encoding pattern), then decodes once more — not a blanket second decode. The plan must follow this exact approach.

**Fix required in:** Phase 01 `extractSasUrl` + Phase 02 `parseSasExpiry` input (receives already-decoded URL, so parseSasExpiry itself is fine).

---

### F4 — High: MutationObserver Targets Wrong Document

**Current plan:** "setupObserver() — `new MutationObserver(callback)` on `document.body`" — intending to watch inside the `playerFrame` iframe for the Office URL to appear.

**Problem with parent-frame approach (F2):**  
If pptx-scanner.js runs in the parent page (recommended fix from F2), the MutationObserver must watch the PARENT document for:
1. `playerFrame` element to appear (if not yet in DOM when script runs)
2. Then, once iframe exists, content inside it to be written

**Problem with iframe injection approach (current plan):**  
Even if pptx-scanner.js runs inside the iframe, the Office Viewer URL appears in the outerHTML when the iframe HTML is first written. By `document_idle` it should already be there. MutationObserver in this context watches for the HTML to change AFTER load — but the content is static once written. The observer is watching the wrong thing.

**Real timing issue:** The Office URL may appear BEFORE `document_idle` fires (content already there) or the iframe may reload via SPA navigation. The current plan handles neither case correctly for the parent-frame approach.

**Fix:** If adopting parent-frame approach:
- Initial scan: `document.getElementById('playerFrame')` → if exists, read immediately
- MutationObserver on parent `document.body` watching for `playerFrame` to be added (childList, subtree)
- Also re-scan when `playerFrame` navigation changes (add `load` event listener on the iframe element)

---

### F5 — Medium: Hardcoded Azure Blob Domain Assumption

**Current plan:** `AZURE_BLOB_DOMAIN = 'lwfiles.blob.core.windows.net'`

**Risk:** This is observed from VinUni tenant only. LearnWorlds may use different Azure storage subdomains for different regions or tenants (e.g., `lwfiles-eu.blob.core.windows.net` for EU-region schools). A user of this extension on a different LearnWorlds tenant would get "URL domain not in allowed list" error silently.

**Mitigation options:**
1. Make AZURE_BLOB_DOMAIN configurable in options page (adds complexity)
2. Match any `*.blob.core.windows.net` subdomain (broader but acceptable since SAS token is self-authenticating and the URL comes from same-origin LW iframe)
3. Keep hardcoded but document the assumption clearly in options page

**Recommended fix:** Match `*.blob.core.windows.net` pattern in domain validation:
```javascript
const isAzureBlob = parsed.hostname.endsWith('.blob.core.windows.net');
```
This is safe because the URL originates from the trusted LW iframe (same-origin controlled), not user input.

---

### F6 — Medium: No Domain Early-Exit Before Observer Setup

**Current plan:** pptx-scanner.js runs on all frames, does initial scan, then sets MutationObserver if nothing found.

**Problem:** The domain check (`chrome.storage.sync.get`) is async. The script potentially sets up MutationObserver on EVERY PAGE before the async check returns, then disconnects only if not allowed. A `setTimeout(() => observer.disconnect(), 10000)` running on every frame of every non-LW page for 10 seconds wastes memory.

**Fix:** Check domain FIRST (async), only proceed with scan+observer if allowed. Pattern already in detector.js:
```javascript
async function init() {
  const allowed = await isAllowedDomain(location.hostname);
  if (!allowed) return;
  // then scan / observe
}
init();
```

---

### F7 — Medium: Manifest Matches Too Broad

**Current plan:** `"matches": ["<all_urls>"]` for pptx-scanner content_scripts

**Problem:** pptx-scanner.js then runs (and consumes memory/CPU for observer) on EVERY page, not just LW pages. detector.js uses `<all_urls>` with in-code filtering — the same pattern adds double overhead.

**Fix:** Restrict to LW domains in manifest (mirrors `web_accessible_resources` matches):
```json
"matches": [
  "*://*.learnworlds.com/*",
  "*://*.vinuni.edu.vn/*"
]
```
This is also cleaner from a privacy/permissions standpoint (extension doesn't run code on non-LW pages).

---

### F8 — Low: MutationObserver `characterData: true` Overhead

**Current plan:** `{ subtree: true, childList: true, characterData: true }`

`characterData: true` fires a mutation for every text node change in the entire subtree — extremely noisy in dynamic content. The Office URL appears as an attribute or in injected HTML markup, not as a text node change. `childList: true, subtree: true` is sufficient.

**Fix:** Remove `characterData: true` from observer config.

---

### F9 — Low: plan.md Self-Contradiction

In `plan.md` under "Key Architecture Decision":
> "pptx-scanner is NOT injected at all — it's a **second content script**"
> "Actually pptx-scanner is NOT injected at all — it's a **second content script** registered in manifest.json, OR its logic is invoked directly from detector.js"
> "**Final decision:** PPTX scan logic extracted to `content/pptx-scanner.js` loaded as a **separate content_scripts entry**"

The note "NOT injected at all" contradicts "separate content_scripts entry" — content_scripts ARE injected (by Chrome, not manually). The "NOT injected" comment meant "not dynamically injected like injected.js via script tag" but reads confusingly. Clarify in plan.md.

---

## Required Plan Updates

### Phase 01 — Must change execution model (F1+F2)

**Delete:** `all_frames: true` + running inside iframe approach

**Replace with:** Parent-frame approach:
- pptx-scanner.js runs in parent frame (top-level LW course page)
- `document.getElementById('playerFrame')` → access `contentWindow.document`
- MutationObserver on parent body watching for `playerFrame` element + iframe load events

### Phase 01 — Fix double-decode (F3)

Replace:
```javascript
let url = decodeURIComponent(srcMatch[1]);
if (url.includes('%')) url = decodeURIComponent(url);
```
With:
```javascript
let url = decodeURIComponent(srcMatch[1]);
if (url.includes('%25')) {
  url = decodeURIComponent(url.replace(/%25/gi, '%'));
}
```

### Phase 02 — Widen Azure domain match (F5)

```javascript
const isAzureBlob = parsed.hostname.endsWith('.blob.core.windows.net');
```

### Phase 04 — Fix manifest (F1, F7)

Option A (if keeping iframe injection): Add `"match_about_blank": true` + verify playerFrame src
Option B (if adopting parent-frame approach from F2): Remove `all_frames: true`, restrict matches to LW domains only

---

## Unresolved Questions

1. **Critical:** Does `playerFrame` always have empty `src` attribute, or does LearnWorlds sometimes use a real same-origin URL as `src`? This determines whether F1/F2 fix is mandatory or optional. **Action:** Inspect `playerFrame.src` in DevTools on live site before implementing.
2. **Medium:** Is `lwfiles.blob.core.windows.net` consistent across all LearnWorlds tenants globally? Need verification from at least one other tenant.
3. **Low:** Does MutationObserver on parent body fire when JavaScript writes into `playerFrame` document (vs just when the iframe element is added to DOM)? The Office URL appears inside the iframe, not in the parent DOM.
