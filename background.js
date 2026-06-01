'use strict';

// Service Worker — handles PDF detection messages and downloads
console.log('[LW-DL] Background service worker started');

const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];
const PDF_TTL_MS = 115000; // slightly under 120s JWT expiry fallback

// ── Message Router ────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'pdfDetected') {
    handlePdfDetected(message, sender);
    return false;
  }
  if (message.action === 'downloadPdf') {
    handleDownload(message.storageKey).then(sendResponse);
    return true; // keep channel open for async response
  }
  if (message.action === 'getPdfList') {
    getPdfList().then(sendResponse);
    return true;
  }
  if (message.action === 'cleanupExpired') {
    cleanupExpired().then(sendResponse);
    return true;
  }
  return false;
});

// ── PDF Detection ─────────────────────────────────────────────────────────────

async function handlePdfDetected(message, sender) {
  const { url, filename } = message;
  if (!url) return;

  // Parse JWT expiry — cap at 5 minutes max to prevent spoofed exp claims
  let expiresAt = Date.now() + PDF_TTL_MS;
  try {
    const jwt = new URL(url).searchParams.get('jwt');
    if (jwt) {
      // Normalize base64url → base64 before decoding
      const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(b64));
      // Guard: only use exp if it's a finite number (prevents NaN/Infinity expiresAt)
      if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
        expiresAt = Math.min(payload.exp * 1000, Date.now() + 300000);
      }
    }
  } catch {
    // use default TTL
  }

  const tabId = sender.tab?.id;
  // Key by tabId only — re-opening the same PDF overwrites instead of accumulating
  const key = `pdf_${tabId}`;

  const entry = { url, filename, expiresAt, tabId, detectedAt: Date.now() };
  try {
    await chrome.storage.session.set({ [key]: entry });
  } catch (err) {
    console.error('[LW-DL] Storage error:', err.message);
    return;
  }

  console.log('[LW-DL] PDF detected:', filename, 'expires in', Math.round((expiresAt - Date.now()) / 1000), 's');
  await updateBadge();
}

// ── Download ──────────────────────────────────────────────────────────────────

function matchesDomain(hostname, pattern) {
  if (pattern.startsWith('*.')) {
    const base = pattern.slice(2);
    return hostname === base || hostname.endsWith('.' + base);
  }
  return hostname === pattern || hostname.endsWith('.' + pattern);
}

async function handleDownload(storageKey) {
  const data = await chrome.storage.session.get(storageKey);
  const entry = data[storageKey];

  if (!entry) {
    return { error: 'not_found', message: 'PDF entry not found. Try refreshing.' };
  }
  if (Date.now() > entry.expiresAt) {
    await chrome.storage.session.remove(storageKey);
    await updateBadge();
    return { error: 'expired', message: 'JWT token expired. Reopen the PDF unit and try again.' };
  }

  // Validate URL domain + scheme before fetching with credentials
  try {
    const parsed = new URL(entry.url);
    if (parsed.protocol !== 'https:') {
      return { error: 'invalid_url', message: 'Only HTTPS URLs are allowed.' };
    }
    const { allowedDomains = DEFAULT_DOMAINS } = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
    if (!allowedDomains.some(d => matchesDomain(parsed.hostname, d))) {
      return { error: 'invalid_url', message: 'URL domain is not in the allowed list.' };
    }
  } catch {
    return { error: 'invalid_url', message: 'Malformed URL.' };
  }

  // Sanitize filename — strip path separators and parent directory references
  const rawName = entry.filename || 'document.pdf';
  let safeFilename = rawName.replace(/[/\\]/g, '_').replace(/\.\./g, '_').replace(/^\./, '_') || 'document.pdf';
  if (!safeFilename.toLowerCase().endsWith('.pdf')) safeFilename += '.pdf';

  // Pass URL directly to chrome.downloads (no fetch+blob needed — avoids MV3 SW limitations)
  // Chrome download engine includes session cookies automatically
  try {
    const downloadId = await chrome.downloads.download({
      url: entry.url,
      filename: safeFilename,
      conflictAction: 'uniquify',
    });
    return { success: true, downloadId, filename: safeFilename };
  } catch (err) {
    return { error: 'download_failed', message: err.message };
  }
}

async function getPdfList() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();
  const pdfs = Object.entries(allData)
    .filter(([key]) => key.startsWith('pdf_'))
    .map(([key, entry]) => ({
      storageKey: key,
      filename: entry.filename,
      expiresAt: entry.expiresAt,
      isExpired: now > entry.expiresAt,
      secondsLeft: Math.max(0, Math.round((entry.expiresAt - now) / 1000)),
      detectedAt: entry.detectedAt,
    }))
    .sort((a, b) => b.detectedAt - a.detectedAt);
  return { pdfs };
}

async function cleanupExpired() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();
  const expiredKeys = Object.entries(allData)
    .filter(([key, entry]) => key.startsWith('pdf_') && now > entry.expiresAt)
    .map(([key]) => key);
  if (expiredKeys.length > 0) {
    await chrome.storage.session.remove(expiredKeys);
  }
  await updateBadge();
  return { removed: expiredKeys.length };
}

// ── Badge ─────────────────────────────────────────────────────────────────────

async function updateBadge() {
  try {
    const allData = await chrome.storage.session.get(null);
    const now = Date.now();
    const validCount = Object.entries(allData)
      .filter(([key, entry]) => key.startsWith('pdf_') && now <= entry.expiresAt)
      .length;
    await chrome.action.setBadgeText({ text: validCount > 0 ? String(validCount) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
  } catch {
    // badge update is non-critical
  }
}

// ── Install Handler ───────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // openOptionsPage does not require "tabs" permission
    chrome.runtime.openOptionsPage();
  }
});
