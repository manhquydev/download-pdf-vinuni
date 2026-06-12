'use strict';

let countdownInterval = null;
let currentPdfs = [];

function formatTime(secondsLeft) {
  if (secondsLeft <= 0) return { text: 'Expired', cls: 'expired' };
  if (secondsLeft < 30) return { text: `${secondsLeft}s left`, cls: 'warning' };
  return { text: `${secondsLeft}s left`, cls: 'ok' };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createFileItem(pdf) {
  const timer = formatTime(pdf.secondsLeft);
  // safeType is always "pdf" or "pptx" — hardcoded ternary, never user-controlled
  const safeType = pdf.fileType === 'pptx' ? 'pptx' : 'pdf';

  const item = document.createElement('div');
  item.className = 'pdf-item';
  item.dataset.key = pdf.storageKey;

  const info = document.createElement('div');
  info.className = 'pdf-info';

  const filenameRow = document.createElement('div');
  filenameRow.className = 'pdf-filename';
  filenameRow.title = pdf.filename;

  const badge = document.createElement('span');
  badge.className = `type-badge type-${safeType}`;
  badge.textContent = safeType.toUpperCase();

  const filenameText = document.createTextNode(pdf.filename);

  filenameRow.appendChild(badge);
  filenameRow.appendChild(filenameText);

  const timerEl = document.createElement('div');
  timerEl.className = `pdf-timer ${timer.cls}`;
  timerEl.textContent = timer.text;

  const msgEl = document.createElement('div');
  msgEl.className = 'pdf-msg';

  info.appendChild(filenameRow);
  info.appendChild(timerEl);
  info.appendChild(msgEl);

  const btn = document.createElement('button');
  btn.className = 'btn-download';
  btn.dataset.key = pdf.storageKey;
  btn.disabled = pdf.isExpired;
  btn.textContent = pdf.isExpired ? 'Expired' : 'Download';
  btn.addEventListener('click', () => handleDownloadClick(btn));

  item.appendChild(info);
  item.appendChild(btn);
  return item;
}

function renderPdfList(pdfs) {
  const container = document.getElementById('pdf-list');
  const footer = document.getElementById('footer');

  container.textContent = '';

  if (!pdfs || pdfs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No files detected. Open a PDF or PPTX unit in LearnWorlds.';
    container.appendChild(empty);
    footer.textContent = 'Open a lesson unit to detect files.';
    return;
  }

  footer.textContent = `${pdfs.length} file${pdfs.length !== 1 ? 's' : ''} detected`;
  pdfs.forEach(pdf => container.appendChild(createFileItem(pdf)));
}

function updateCountdowns() {
  const now = Date.now();
  currentPdfs.forEach(pdf => {
    const item = document.querySelector(`.pdf-item[data-key="${CSS.escape(pdf.storageKey)}"]`);
    if (!item) return;
    const secondsLeft = Math.max(0, Math.round((pdf.expiresAt - now) / 1000));
    const isExpired = now > pdf.expiresAt;
    const timer = formatTime(secondsLeft);
    const timerEl = item.querySelector('.pdf-timer');
    const btn = item.querySelector('.btn-download');
    if (timerEl) {
      timerEl.textContent = timer.text;
      timerEl.className = `pdf-timer ${timer.cls}`;
    }
    if (btn && !btn.classList.contains('downloading')) {
      btn.disabled = isExpired;
      btn.textContent = isExpired ? 'Expired' : 'Download';
    }
  });
}

async function handleDownloadClick(btn) {
  const storageKey = btn.dataset.key;
  const item = btn.closest('.pdf-item');
  const msgEl = item.querySelector('.pdf-msg');

  btn.disabled = true;
  btn.textContent = 'Downloading…';
  btn.classList.add('downloading');

  const result = await chrome.runtime.sendMessage({ action: 'downloadPdf', storageKey })
    .catch(() => null);

  btn.classList.remove('downloading');

  if (result && result.success) {
    btn.textContent = 'Downloaded!';
    msgEl.textContent = `✓ ${result.filename}`;
    msgEl.className = 'pdf-msg msg-success';
  } else {
    btn.disabled = false;
    btn.textContent = 'Retry';
    msgEl.textContent = '✗ ' + ((result && result.message) || 'Download failed.');
    msgEl.className = 'pdf-msg msg-error';
  }
}

async function init() {
  await chrome.runtime.sendMessage({ action: 'cleanupExpired' }).catch(() => null);

  const response = await chrome.runtime.sendMessage({ action: 'getPdfList' }).catch(() => null);
  currentPdfs = (response && response.pdfs) ? response.pdfs : [];
  renderPdfList(currentPdfs);

  if (countdownInterval) clearInterval(countdownInterval);
  countdownInterval = setInterval(updateCountdowns, 1000);
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('settings-link').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  init();
});
