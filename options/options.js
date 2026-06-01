'use strict';

const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];

let currentDomains = [];

function isValidDomain(domain) {
  if (!domain) return false;
  if (domain.includes('://') || domain.includes('/')) return false;
  const normalized = domain.startsWith('*.') ? domain.slice(2) : domain;
  return /^[a-zA-Z0-9][a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(normalized);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderDomainList(domains) {
  const list = document.getElementById('domain-list');
  list.innerHTML = domains.map((domain, idx) => `
    <li>
      <span class="domain-text">${escapeHtml(domain)}</span>
      <button class="remove-btn" data-index="${idx}" title="Remove">✕</button>
    </li>`).join('');

  list.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => removeDomain(parseInt(btn.dataset.index, 10)));
  });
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

// Sync across tabs: if settings are open in two tabs, keep both in sync
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.allowedDomains) {
    currentDomains = changes.allowedDomains.newValue;
    renderDomainList(currentDomains);
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  const result = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
  currentDomains = result.allowedDomains;
  renderDomainList(currentDomains);

  document.getElementById('add-btn').addEventListener('click', addDomain);
  document.getElementById('domain-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDomain();
  });
  document.getElementById('reset-btn').addEventListener('click', resetDefaults);
});
