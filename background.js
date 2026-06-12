'use strict';

// Service Worker — handles PDF/PPTX detection messages and downloads
console.log('[LW-DL] Background service worker started');

const DEFAULT_DOMAINS = ['learnworlds.com', 'vinuni.edu.vn'];
const AZURE_BLOB_DOMAIN = 'lwfiles.blob.core.windows.net';
const PDF_TTL_MS = 115000; // slightly under 120s JWT expiry fallback
const SAS_TTL_MS = 115000; // fallback when se= param missing/invalid

// ── Message Router ────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'pdfDetected') {
    handleFileDetected(message, sender, 'pdf');
    return false;
  }
  if (message.action === 'pptxDetected') {
    handleFileDetected(message, sender, 'pptx');
    return false;
  }
  if (message.action === 'downloadPdf') {
    handleDownload(message.storageKey).then(sendResponse);
    return true; // keep channel open for async response
  }
  if (message.action === 'getPdfList') {
    getFileList().then(sendResponse);
    return true;
  }
  if (message.action === 'cleanupExpired') {
    cleanupExpired().then(sendResponse);
    return true;
  }
  return false;
});

// ── Expiry Parsers ────────────────────────────────────────────────────────────

function parsePdfExpiry(url) {
  try {
    const jwt = new URL(url).searchParams.get('jwt');
    if (jwt) {
      // Normalize base64url → base64 before decoding
      const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(b64));
      // Guard: only use exp if it's a finite number (prevents NaN/Infinity expiresAt)
      if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
        return Math.min(payload.exp * 1000, Date.now() + 300000);
      }
    }
  } catch {
    // use default TTL
  }
  return Date.now() + PDF_TTL_MS;
}

function parseSasExpiry(sasUrl) {
  try {
    const seMatch = sasUrl.match(/[?&]se=([^&]+)/);
    if (!seMatch) return Date.now() + SAS_TTL_MS;
    const expireTime = new Date(decodeURIComponent(seMatch[1]));
    if (isNaN(expireTime.getTime())) return Date.now() + SAS_TTL_MS;
    // Cap at 5 min regardless of actual SAS validity — keeps session storage bounded
    return Math.min(expireTime.getTime(), Date.now() + 300000);
  } catch {
    return Date.now() + SAS_TTL_MS;
  }
}

// ── File Detection ────────────────────────────────────────────────────────────

async function handleFileDetected(message, sender, fileType) {
  const { url, filename } = message;
  if (!url) return;

  const expiresAt = fileType === 'pdf' ? parsePdfExpiry(url) : parseSasExpiry(url);
  const tabId = sender.tab?.id;
  if (tabId == null) return; // reject messages not tied to a real tab
  // Key by tabId only — re-opening the same file overwrites instead of accumulating
  const key = `${fileType}_${tabId}`;
  const entry = { url, filename, expiresAt, tabId, detectedAt: Date.now(), fileType };

  try {
    await chrome.storage.session.set({ [key]: entry });
  } catch (err) {
    console.error('[LW-DL] Storage error:', err.message);
    return;
  }

  const label = fileType.toUpperCase();
  console.log(`[LW-DL] ${label} detected:`, filename, 'expires in', Math.round((expiresAt - Date.now()) / 1000), 's');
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
    return { error: 'not_found', message: 'File entry not found. Try refreshing.' };
  }
  if (Date.now() > entry.expiresAt) {
    await chrome.storage.session.remove(storageKey);
    await updateBadge();
    const tokenLabel = entry.fileType === 'pptx' ? 'SAS token' : 'JWT token';
    const hint = entry.fileType === 'pptx' ? 'Reload the lesson and try again.' : 'Reopen the PDF unit and try again.';
    return { error: 'expired', message: `${tokenLabel} expired. ${hint}` };
  }

  // Validate URL domain + scheme
  try {
    const parsed = new URL(entry.url);
    if (parsed.protocol !== 'https:') {
      return { error: 'invalid_url', message: 'Only HTTPS URLs are allowed.' };
    }
    const { allowedDomains = DEFAULT_DOMAINS } = await chrome.storage.sync.get({ allowedDomains: DEFAULT_DOMAINS });
    const isAllowed = allowedDomains.some(d => matchesDomain(parsed.hostname, d))
      || parsed.hostname === AZURE_BLOB_DOMAIN;
    if (!isAllowed) {
      return { error: 'invalid_url', message: 'URL domain is not in the allowed list.' };
    }
  } catch {
    return { error: 'invalid_url', message: 'Malformed URL.' };
  }

  // Sanitize filename — strip path separators and parent directory references
  const fileType = entry.fileType || (storageKey.startsWith('pdf_') ? 'pdf' : 'pptx');
  const ext = `.${fileType}`;
  const rawName = entry.filename || `document${ext}`;
  let safeFilename = rawName.replace(/[/\\]/g, '_').replace(/\.\./g, '_').replace(/^\./, '_') || `document${ext}`;
  if (!safeFilename.toLowerCase().endsWith(ext)) safeFilename += ext;

  // Pass URL directly to chrome.downloads (no fetch+blob needed — avoids MV3 SW limitations)
  // SAS URLs are self-authenticating; no session cookies required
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

async function getFileList() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();
  const files = Object.entries(allData)
    .filter(([key]) => key.startsWith('pdf_') || key.startsWith('pptx_'))
    .map(([key, entry]) => ({
      storageKey: key,
      filename: entry.filename,
      expiresAt: entry.expiresAt,
      isExpired: now > entry.expiresAt,
      secondsLeft: Math.max(0, Math.round((entry.expiresAt - now) / 1000)),
      detectedAt: entry.detectedAt,
      fileType: entry.fileType || (key.startsWith('pdf_') ? 'pdf' : 'pptx'),
    }))
    .sort((a, b) => b.detectedAt - a.detectedAt);
  return { pdfs: files }; // keep key "pdfs" for popup backward compat
}

async function cleanupExpired() {
  const allData = await chrome.storage.session.get(null);
  const now = Date.now();
  const expiredKeys = Object.entries(allData)
    .filter(([key, entry]) =>
      (key.startsWith('pdf_') || key.startsWith('pptx_')) && now > entry.expiresAt
    )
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
      .filter(([key, entry]) =>
        (key.startsWith('pdf_') || key.startsWith('pptx_')) && now <= entry.expiresAt
      ).length;
    await chrome.action.setBadgeText({ text: validCount > 0 ? String(validCount) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
  } catch {
    // badge update is non-critical
  }
}

// ── Install Handler ───────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage();
  }
});
