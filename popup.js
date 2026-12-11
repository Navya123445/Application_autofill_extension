// =============================================
// AutoFill Agent — Popup Script
// Manages tabs, settings, and fill orchestration
// =============================================

document.addEventListener('DOMContentLoaded', init);

function init() {
  setupTabs();
  loadSettings();
  setupFillButton();
  setupSaveButton();
  setupKeyToggle();
}

// ── Tab Navigation ──────────────────────────
function setupTabs() {
  const tabs = document.querySelectorAll('.tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

// ── Settings Persistence ────────────────────
async function loadSettings() {
  const data = await chrome.storage.local.get(['apiKey', 'resumeText', 'profileText']);
  if (data.apiKey) document.getElementById('api-key').value = data.apiKey;
  if (data.resumeText) document.getElementById('resume-text').value = data.resumeText;
  if (data.profileText) document.getElementById('profile-text').value = data.profileText;

  // If resume/profile are empty, load defaults from bundled files
  if (!data.resumeText) {
    try {
      let res = await fetch(chrome.runtime.getURL('resume.md')).catch(() => null);
      if (!res || !res.ok) res = await fetch(chrome.runtime.getURL('resume.example.md'));
      const text = await res.text();
      document.getElementById('resume-text').value = text;
    } catch (e) { /* ignore */ }
  }
  if (!data.profileText) {
    try {
      let res = await fetch(chrome.runtime.getURL('profile.json')).catch(() => null);
      if (!res || !res.ok) res = await fetch(chrome.runtime.getURL('profile.example.json'));
      const text = await res.text();
      document.getElementById('profile-text').value = text;
    } catch (e) { /* ignore */ }
  }
}

function setupSaveButton() {
  document.getElementById('btn-save').addEventListener('click', async () => {
    const apiKey = document.getElementById('api-key').value.trim();
    const resumeText = document.getElementById('resume-text').value.trim();
    const profileText = document.getElementById('profile-text').value.trim();

    await chrome.storage.local.set({ apiKey, resumeText, profileText });

    const status = document.getElementById('save-status');
    status.classList.remove('hidden');
    setTimeout(() => status.classList.add('hidden'), 2500);
  });
}

function setupKeyToggle() {
  const toggle = document.getElementById('toggle-key');
  const input = document.getElementById('api-key');
  toggle.addEventListener('click', () => {
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    toggle.textContent = isPassword ? '🙈' : '👁️';
  });
}

// ── Fill Form Logic ─────────────────────────
function setupFillButton() {
  document.getElementById('btn-fill').addEventListener('click', handleFill);
}

async function handleFill() {
  const btn = document.getElementById('btn-fill');
  const statusArea = document.getElementById('status-area');
  const resultArea = document.getElementById('result-area');
  const statusText = document.getElementById('status-text');
  const statusProgress = document.getElementById('status-progress');

  // Reset UI
  resultArea.classList.add('hidden');
  statusArea.classList.remove('hidden');
  btn.disabled = true;

  try {
    // Step 1: Check API key
    updateStatus(statusText, statusProgress, 'Checking settings...', 10);
    const data = await chrome.storage.local.get(['apiKey', 'resumeText', 'profileText']);
    if (!data.apiKey) {
      throw new Error('No API key set. Go to Settings and paste your Gemini API key.');
    }
    if (!data.resumeText) {
      throw new Error('No resume set. Go to Settings and paste your resume.');
    }

    // Step 2: Get active tab and inject content script / extract fields
    updateStatus(statusText, statusProgress, 'Extracting form fields...', 25);

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('No active tab found.');

    // Inject content script explicitly to ensure it's loaded
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content_script.js']
      });
    } catch (e) {
      // Already injected, that's fine
    }

    // Send extract message
    const extraction = await chrome.tabs.sendMessage(tab.id, { action: 'extract' });

    if (!extraction || !extraction.fields || extraction.fields.length === 0) {
      throw new Error('No fillable form fields found on this page.');
    }

    updateStatus(statusText, statusProgress, `Found ${extraction.fields.length} fields. Generating answers...`, 50);

    // Step 3: Send to background for Gemini API call
    const response = await chrome.runtime.sendMessage({
      action: 'generateAnswers',
      fields: extraction.fields,
      pageContext: extraction.pageContext,
      resumeText: data.resumeText,
      profileText: data.profileText,
      apiKey: data.apiKey
    });

    if (response.error) {
      throw new Error(response.error);
    }

    updateStatus(statusText, statusProgress, 'Filling form...', 80);

    // Step 4: Send fill command to content script
    const fillResult = await chrome.tabs.sendMessage(tab.id, {
      action: 'fill',
      answers: response.answers
    });

    updateStatus(statusText, statusProgress, 'Done!', 100);

    // Show result
    showResult(
      fillResult.filledCount || 0,
      fillResult.totalFields || 0,
      true
    );

  } catch (err) {
    showResult(0, 0, false, err.message);
  } finally {
    btn.disabled = false;
  }
}

function updateStatus(textEl, progressEl, message, percent) {
  textEl.textContent = message;
  progressEl.style.width = `${percent}%`;
}

function showResult(filled, total, success, errorMsg) {
  const resultArea = document.getElementById('result-area');
  const resultIcon = document.getElementById('result-icon');
  const resultText = document.getElementById('result-text');

  resultArea.classList.remove('hidden');

  if (success) {
    resultIcon.textContent = '✅';
    resultText.textContent = `Filled ${filled} of ${total} fields successfully!`;
    resultArea.style.borderColor = 'rgba(34, 197, 94, 0.3)';
  } else {
    resultIcon.textContent = '❌';
    resultText.textContent = errorMsg || 'Something went wrong.';
    resultArea.style.borderColor = 'rgba(239, 68, 68, 0.3)';
  }
}
