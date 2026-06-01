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

function renderPdfList(pdfs) {
  const container = document.getElementById('pdf-list');
  const footer = document.getElementById('footer');

  if (!pdfs || pdfs.length === 0) {
    container.innerHTML = '<div class="empty-state">No PDFs detected.<br>Open a PDF unit in LearnWorlds.</div>';
    footer.textContent = 'Open a PDF unit to detect files.';
    return;
  }

  footer.textContent = `${pdfs.length} PDF${pdfs.length !== 1 ? 's' : ''} detected`;

  container.innerHTML = pdfs.map(pdf => {
    const timer = formatTime(pdf.secondsLeft);
    return `
      <div class="pdf-item" data-key="${escapeHtml(pdf.storageKey)}">
        <div class="pdf-info">
          <div class="pdf-filename" title="${escapeHtml(pdf.filename)}">${escapeHtml(pdf.filename)}</div>
          <div class="pdf-timer ${timer.cls}">${timer.text}</div>
          <div class="pdf-msg"></div>
        </div>
        <button class="btn-download" data-key="${escapeHtml(pdf.storageKey)}" ${pdf.isExpired ? 'disabled' : ''}>
          ${pdf.isExpired ? 'Expired' : 'Download'}
        </button>
      </div>`;
  }).join('');

  container.querySelectorAll('.btn-download').forEach(btn => {
    btn.addEventListener('click', () => handleDownloadClick(btn));
  });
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

  const result = await chrome.runtime.sendMessage({ action: 'downloadPdf', storageKey });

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
  await chrome.runtime.sendMessage({ action: 'cleanupExpired' });

  const response = await chrome.runtime.sendMessage({ action: 'getPdfList' });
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
