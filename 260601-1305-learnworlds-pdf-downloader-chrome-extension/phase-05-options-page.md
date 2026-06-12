---
phase: 5
title: Options Page
status: completed
priority: P2
effort: 2h
dependencies:
  - 4
---

# Phase 5: Options Page

## Overview

Build the extension's settings page where users can add or remove LearnWorlds school domains. Stored in `chrome.storage.sync` so settings persist across browser restarts and sync across devices. Default domains (`learnworlds.com`, `vinuni.edu.vn`) are pre-populated on first install.

## Context Links

- [Phase 2: Detection Mechanism](./phase-02-detection-mechanism.md) — uses allowedDomains from storage

## Requirements

- Functional: display current allowed domains list
- Functional: add new domain via input + button
- Functional: remove domain via ✕ button per entry
- Functional: persist to `chrome.storage.sync` on change
- Functional: validate domain format before adding (no http://, no slashes)
- Non-functional: auto-save (no explicit Save button needed)

## Architecture

```
options.html → options.js (DOMContentLoaded)
  1. chrome.storage.sync.get({allowedDomains: DEFAULT_DOMAINS}) → render list
  2. Add domain form: validate → prepend to list → save to storage
  3. Remove button per item → filter list → save to storage
  4. Storage change listener (in case options opened in multiple tabs)
```

## Related Code Files

- Modify: `options/options.html`
- Modify: `options/options.js`
- Create: `options/options.css`

## Implementation Steps

### Step 1: `options/options.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>LearnWorlds PDF Downloader — Settings</title>
  <link rel="stylesheet" href="options.css">
</head>
<body>
  <div id="app">
    <h1>Settings</h1>

    <section>
      <h2>Allowed Domains</h2>
      <p class="hint">
        The extension activates only on these domains.
        Add your school's domain if not listed.
        Example: <code>myschool.learnworlds.com</code>
      </p>

      <div id="add-form">
        <input type="text" id="domain-input" placeholder="e.g. school.learnworlds.com">
        <button id="add-btn">Add</button>
      </div>
      <div id="domain-error" class="error" style="display:none"></div>

      <ul id="domain-list"></ul>
    </section>

    <section>
      <h2>Reset</h2>
      <button id="reset-btn" class="btn-danger">Restore Defaults</button>
    </section>

    <div id="save-status" class="status"></div>
  </div>
  <script src="options.js"></script>
</body>
</html>
```

### Step 2: `options/options.css`

```css
* { box-sizing: border-box; }

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 14px;
  max-width: 520px;
  margin: 0 auto;
  padding: 24px 20px;
  color: #333;
}

h1 { font-size: 20px; margin-bottom: 20px; color: #1a73e8; }
h2 { font-size: 15px; margin: 20px 0 8px; }
p.hint { color: #666; font-size: 13px; margin-bottom: 12px; }
code { background: #f5f5f5; padding: 1px 5px; border-radius: 3px; }

#add-form { display: flex; gap: 8px; margin-bottom: 6px; }
#domain-input {
  flex: 1;
  padding: 7px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}
#domain-input:focus { outline: none; border-color: #1a73e8; }

button {
  padding: 7px 14px;
  border: none;
  border-radius: 4px;
  background: #1a73e8;
  color: #fff;
  cursor: pointer;
  font-size: 13px;
}
button:hover { background: #1557b0; }

.btn-danger { background: #ea4335; }
.btn-danger:hover { background: #c5221f; }

#domain-list { list-style: none; padding: 0; margin: 10px 0 0; }
#domain-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-radius: 4px;
  background: #f8f9fa;
  margin-bottom: 6px;
}
#domain-list li .domain-text { font-family: monospace; font-size: 13px; }
#domain-list li button.remove-btn {
  background: none;
  color: #ea4335;
  padding: 2px 6px;
  font-size: 14px;
}
#domain-list li button.remove-btn:hover { background: #fce8e6; }

.error { color: #ea4335; font-size: 12px; margin-bottom: 8px; }
.status { font-size: 12px; color: #34a853; margin-top: 16px; min-height: 18px; }
section { margin-bottom: 20px; }
```

### Step 3: `options/options.js`

```js
'use strict';

const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];

function isValidDomain(domain) {
  if (!domain) return false;
  if (domain.includes('://') || domain.includes('/')) return false;
  // Allow wildcard prefix like *.example.com
  const normalized = domain.startsWith('*.') ? domain.slice(2) : domain;
  return /^[a-zA-Z0-9][a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(normalized);
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderDomainList(domains) {
  const list = document.getElementById('domain-list');
  list.innerHTML = domains.map((domain, idx) => `
    <li>
      <span class="domain-text">${escapeHtml(domain)}</span>
      <button class="remove-btn" data-index="${idx}" title="Remove">✕</button>
    </li>
  `).join('');

  list.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => removeDomain(parseInt(btn.dataset.index)));
  });
}

async function loadDomains() {
  const result = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
  return result.allowedDomains;
}

async function saveDomains(domains) {
  await chrome.storage.sync.set({ allowedDomains: domains });
  showStatus('Saved');
}

function showStatus(msg) {
  const el = document.getElementById('save-status');
  el.textContent = msg;
  setTimeout(() => { el.textContent = ''; }, 2000);
}

function showError(msg) {
  const el = document.getElementById('domain-error');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 3000);
}

let currentDomains = [];

async function addDomain() {
  const input = document.getElementById('domain-input');
  const raw = input.value.trim().toLowerCase();

  if (!raw) return;
  if (!isValidDomain(raw)) {
    showError('Invalid domain format. Example: school.learnworlds.com');
    return;
  }
  if (currentDomains.includes(raw)) {
    showError('Domain already in list.');
    return;
  }

  currentDomains = [raw, ...currentDomains];
  await saveDomains(currentDomains);
  renderDomainList(currentDomains);
  input.value = '';
}

async function removeDomain(index) {
  currentDomains = currentDomains.filter((_, i) => i !== index);
  await saveDomains(currentDomains);
  renderDomainList(currentDomains);
}

async function resetDefaults() {
  if (!confirm('Restore default domains? This will remove custom entries.')) return;
  currentDomains = [...DEFAULT_DOMAINS];
  await saveDomains(currentDomains);
  renderDomainList(currentDomains);
}

document.addEventListener('DOMContentLoaded', async () => {
  currentDomains = await loadDomains();
  renderDomainList(currentDomains);

  document.getElementById('add-btn').addEventListener('click', addDomain);
  document.getElementById('domain-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDomain();
  });
  document.getElementById('reset-btn').addEventListener('click', resetDefaults);
});
```

### Step 4: Update `manifest.json` to reference options page correctly

The `options_page` field should already be set from Phase 1. Verify it points to `options/options.html`.

### Step 5: Test options page

1. Open `chrome://extensions` → find extension → click "Extension options" (or ⚙ in popup)
2. Verify default domains are shown
3. Add `myschool.learnworlds.com` → confirm it appears and persists after reopening
4. Remove an entry → confirm it disappears and storage updates
5. Reset to defaults → confirm only default entries remain

## Todo List

- [ ] Write options.html
- [ ] Write options.css
- [ ] Write options.js with load, render, add, remove, reset
- [ ] Verify options page opens from popup settings icon
- [ ] Test add domain → persists after reopening settings
- [ ] Test remove domain → updates detector.js behavior on next navigation
- [ ] Test validation: adding "http://example.com" shows error

## Success Criteria

- [ ] Options page opens from popup ⚙ icon and from Extension options in `chrome://extensions`
- [ ] Default domains `learnworlds.com` and `vinuni.edu.vn` appear on first open
- [ ] Adding a valid domain persists across browser restarts
- [ ] Invalid domain input shows validation error
- [ ] Domain removal takes effect on next page load (detector.js re-reads storage)

## Risk Assessment

- **`chrome.storage.sync` quota**: 100KB per key, 8KB per item. Domain list is tiny. No issue.
- **Detector timing**: Changes to allowed domains take effect on next page load (detector.js runs at `document_idle`). Not live-updated. Acceptable behavior.

## Security Considerations

- Domains stored in `chrome.storage.sync` are not sensitive — just domain patterns.
- `escapeHtml` prevents XSS from user-entered domain names rendered in innerHTML.
- `isValidDomain` rejects attempts to inject scripts via domain field.

## Next Steps

→ Phase 6: Polish, icons, badge counter
