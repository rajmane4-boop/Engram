/* ═══════════════════════════════════════════════════════════════════════
   ENGRAM – Full-Featured Flashcard Engine
   Features: Markdown, Cram, Theme, Widget, Drag&Drop, Shortcuts,
             SRS (SM-2), Import/Export, Heatmap
   ═══════════════════════════════════════════════════════════════════════ */

// ── Library Imports (safe fallbacks for browser testing) ─────────────
let marked, hljs, Papa;
try { marked = require('marked'); } catch (e) { marked = null; }
try { hljs = require('highlight.js'); } catch (e) { hljs = null; }
try { Papa = require('papaparse'); } catch (e) { Papa = null; }

// ── Configure Marked + highlight.js ─────────────────────────────────
if (marked && hljs) {
  marked.setOptions({
    highlight: function (code, lang) {
      if (lang && hljs.getLanguage(lang)) {
        return hljs.highlight(code, { language: lang }).value;
      }
      return hljs.highlightAuto(code).value;
    },
    breaks: true,
    gfm: true
  });
}

function renderMarkdown(text) {
  if (!text) return '';
  if (marked && marked.parse) {
    // Pre-process: convert image markdown with data: or file: URIs to <img> tags
    // marked.parse() can choke on extremely long base64 URLs
    let processed = text.replace(/!\[([^\]]*)\]\(((?:data:|file:\/\/)[^)]+)\)/g,
      (match, alt, src) => `<img src="${src}" alt="${alt}" style="max-width:100%;border-radius:8px;margin:0.5rem 0;" />`
    );
    return '<div class="markdown-content">' + marked.parse(processed) + '</div>';
  }
  // Fallback: escape HTML and preserve line breaks
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
}

// ── DOM Elements ────────────────────────────────────────────────────
const saveFlashcardBtn = document.getElementById("saveFlashcardBtn");
const clearFormBtn = document.getElementById("clearFormBtn");
const flashcardsContainer = document.getElementById("flashcardsContainer");
const statsDisplay = document.getElementById("statsDisplay");
const closeStudyBtn = document.getElementById("closeStudy");
const flipStudyCardBtn = document.getElementById("flipStudyCardBtn");
const toast = document.getElementById("toast");
const studyMode = document.getElementById("studyMode");
const studyCard = document.getElementById("studyCard");
const studyAllBtn = document.getElementById("studyAllBtn");
const shuffleBtn = document.getElementById("shuffleBtn");
const themeToggleBtn = document.getElementById("themeToggleBtn");
const widgetModeBtn = document.getElementById("widgetModeBtn");
const importBtn = document.getElementById("importBtn");
const exportBtn = document.getElementById("exportBtn");
const reviewDueBtn = document.getElementById("reviewDueBtn");
const prevCardBtn = document.getElementById("prevCardBtn");
const nextCardBtn = document.getElementById("nextCardBtn");
const srsButtons = document.getElementById("srsButtons");
const studyCounter = document.getElementById("studyCounter");
const dropOverlay = document.getElementById("dropOverlay");

// ── State ───────────────────────────────────────────────────────────
let flashcards = [];
let reviewLog = {};       // { "2026-02-16": 5, ... }
let studyDeck = [];       // Cards in current study session
let currentStudyIndex = 0;
let isFlipped = false;
let activeDropField = null; // Which textarea is receiving a drop

// ── Initialize ──────────────────────────────────────────────────────
async function init() {
  await loadFlashcards();
  await loadReviewLog();
  initTheme();
  renderHeatmap();
  setupEventListeners();
  setupDragAndDrop();
  setupGlobalShortcuts();
  setupSettings();
  setupMagicCreate();
}

async function loadFlashcards() {
  if (window.electronAPI) {
    flashcards = await window.electronAPI.loadFlashcards();
  } else {
    flashcards = JSON.parse(localStorage.getItem("flashcards")) || [];
  }
  updateStats();
  updateFlashcardsDisplay();
}

async function loadReviewLog() {
  if (window.electronAPI) {
    reviewLog = await window.electronAPI.loadReviewLog();
  } else {
    reviewLog = JSON.parse(localStorage.getItem("reviewLog")) || {};
  }
}

init();

// ── Event Listeners ─────────────────────────────────────────────────
function setupEventListeners() {
  saveFlashcardBtn.addEventListener("click", saveFlashcard);
  clearFormBtn.addEventListener("click", clearForm);
  closeStudyBtn.addEventListener("click", closeStudySession);
  flipStudyCardBtn.addEventListener("click", flipStudyCard);
  studyAllBtn.addEventListener("click", () => startStudyAll());
  shuffleBtn.addEventListener("click", cramMode);
  themeToggleBtn.addEventListener("click", toggleTheme);
  widgetModeBtn.addEventListener("click", toggleWidgetMode);
  importBtn.addEventListener("click", importCards);
  exportBtn.addEventListener("click", exportCards);
  reviewDueBtn.addEventListener("click", reviewDueCards);
  prevCardBtn.addEventListener("click", prevCard);
  nextCardBtn.addEventListener("click", nextCard);

  // SRS difficulty buttons
  document.querySelectorAll('.srs-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const quality = parseInt(btn.dataset.quality);
      rateSRSCard(quality);
    });
  });

  // Keyboard navigation in study mode
  document.addEventListener('keydown', (e) => {
    if (!studyMode.classList.contains('active')) return;
    switch (e.key) {
      case ' ':
      case 'Enter':
        e.preventDefault();
        flipStudyCard();
        break;
      case 'ArrowLeft':
        prevCard();
        break;
      case 'ArrowRight':
        nextCard();
        break;
      case 'Escape':
        closeStudySession();
        break;
      case '1': rateSRSCard(0); break;
      case '2': rateSRSCard(3); break;
      case '3': rateSRSCard(4); break;
      case '4': rateSRSCard(5); break;
    }
  });
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 1: MARKDOWN RENDERING (built into display functions below)
// ══════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════
// FEATURE 2: CRAM MODE (SHUFFLE)
// ══════════════════════════════════════════════════════════════════════
function shuffleArray(arr) {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function cramMode() {
  if (flashcards.length === 0) {
    showToast("No flashcards to shuffle!", "error");
    return;
  }
  flashcards = shuffleArray(flashcards);
  saveToStorage();
  updateFlashcardsDisplay();
  showToast("🔀 Deck shuffled for cram mode!", "success");
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 3: DARK / LIGHT THEME
// ══════════════════════════════════════════════════════════════════════
function initTheme() {
  const saved = localStorage.getItem('engram-theme');
  if (saved) {
    document.body.setAttribute('data-theme', saved);
  } else if (window.electronAPI) {
    window.electronAPI.getSystemTheme().then(theme => {
      document.body.setAttribute('data-theme', theme);
    });
  }
  updateThemeIcon();
}

function toggleTheme() {
  const current = document.body.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.body.setAttribute('data-theme', next);
  localStorage.setItem('engram-theme', next);
  updateThemeIcon();
}

function updateThemeIcon() {
  const isDark = document.body.getAttribute('data-theme') === 'dark';
  const icon = themeToggleBtn.querySelector('i');
  icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 4: WIDGET MODE
// ══════════════════════════════════════════════════════════════════════
async function toggleWidgetMode() {
  if (!window.electronAPI) {
    showToast("Widget mode is only available in the desktop app", "info");
    return;
  }
  const isWidget = await window.electronAPI.toggleWidgetMode();
  widgetModeBtn.classList.toggle('active', isWidget);
  document.body.classList.toggle('widget-mode', isWidget);
  showToast(isWidget ? '📌 Widget mode on' : '📌 Widget mode off', 'info');
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 5: DRAG & DROP IMAGES
// ══════════════════════════════════════════════════════════════════════
function setupDragAndDrop() {
  const form = document.querySelector('.flashcard-form');
  const textAreas = form.querySelectorAll('textarea.drop-zone');
  let dragCounter = 0;

  form.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    if (e.dataTransfer.types.includes('Files')) {
      dropOverlay.classList.add('visible');
    }
  });

  form.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      dropOverlay.classList.remove('visible');
    }
  });

  form.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  form.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.remove('visible');

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (!file.type.startsWith('image/')) {
      showToast("Only image files can be dropped here", "error");
      return;
    }

    // Determine target textarea (closest or default to front)
    let targetField = document.getElementById('flashcardFront');
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target && target.classList.contains('drop-zone')) {
      targetField = target;
    }

    if (window.electronAPI && file.path) {
      try {
        const savedPath = await window.electronAPI.saveDroppedImage(file.path);
        const mdImage = `![image](file://${savedPath.replace(/\\/g, '/')})`;
        targetField.value += (targetField.value ? '\n' : '') + mdImage;
        showToast("📷 Image attached!", "success");
      } catch (err) {
        showToast("Failed to save image", "error");
      }
    } else {
      // Browser fallback: convert to base64
      const reader = new FileReader();
      reader.onload = function (evt) {
        const mdImage = `![image](${evt.target.result})`;
        targetField.value += (targetField.value ? '\n' : '') + mdImage;
        showToast("📷 Image attached (base64)!", "success");
      };
      reader.readAsDataURL(file);
    }
  });
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 6: GLOBAL KEYBOARD SHORTCUTS
// ══════════════════════════════════════════════════════════════════════
function setupGlobalShortcuts() {
  if (!window.electronAPI) return;

  window.electronAPI.onGlobalShortcutNewCard((text) => {
    // Pre-fill the front content with whatever was on the clipboard
    document.getElementById('flashcardFront').value = text || '';
    document.getElementById('flashcardTitle').focus();
    showToast("📋 Card from clipboard – fill in and save!", "info");
  });

  window.electronAPI.onGlobalShortcutStudy(() => {
    startStudyAll();
  });
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 7: SPACED REPETITION (SM-2 Algorithm)
// ══════════════════════════════════════════════════════════════════════

function initSRSFields(card) {
  if (card.interval === undefined) {
    card.interval = 0;           // days until next review
    card.repetitions = 0;        // successful reviews in a row
    card.easeFactor = 2.5;       // ease factor
    card.nextReviewDate = null;  // ISO date string
  }
  return card;
}

function calculateNextReview(card, quality) {
  // quality: 0 = Again, 3 = Hard, 4 = Good, 5 = Easy
  card = initSRSFields(card);

  if (quality < 3) {
    // Failed – reset
    card.repetitions = 0;
    card.interval = 0;
  } else {
    if (card.repetitions === 0) {
      // First review: differentiate by quality
      if (quality === 3) card.interval = 1;       // Hard → 1 day
      else if (quality === 4) card.interval = 3;   // Good → 3 days
      else card.interval = 7;                      // Easy → 7 days
    } else if (card.repetitions === 1) {
      if (quality === 3) card.interval = 4;        // Hard → 4 days
      else if (quality === 4) card.interval = 7;   // Good → 7 days
      else card.interval = 14;                     // Easy → 14 days
    } else {
      let modifier = quality === 3 ? 0.8 : quality === 5 ? 1.3 : 1.0;
      card.interval = Math.round(card.interval * card.easeFactor * modifier);
    }
    card.repetitions++;
  }

  // Update ease factor
  card.easeFactor = card.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (card.easeFactor < 1.3) card.easeFactor = 1.3;

  // Set next review date
  const now = new Date();
  if (quality < 3) {
    // Repeat soon (skip to next card, will be due immediately)
    card.nextReviewDate = now.toISOString();
  } else {
    const next = new Date(now);
    next.setDate(next.getDate() + card.interval);
    card.nextReviewDate = next.toISOString();
  }

  return card;
}

function getDueCards() {
  const now = new Date();
  return flashcards.filter(card => {
    if (!card.nextReviewDate) return true;  // Never reviewed = due
    return new Date(card.nextReviewDate) <= now;
  });
}

function getCardSRSStatus(card) {
  if (!card.nextReviewDate) return 'due';
  const now = new Date();
  const next = new Date(card.nextReviewDate);
  const diffDays = (next - now) / (1000 * 60 * 60 * 24);
  if (diffDays <= 0) return 'due';
  if (card.interval >= 21) return 'mastered';
  return 'upcoming';
}

function rateSRSCard(quality) {
  if (studyDeck.length === 0) return;

  const card = studyDeck[currentStudyIndex];
  const cardIndex = flashcards.findIndex(c => c.id === card.id);
  if (cardIndex === -1) return;

  flashcards[cardIndex] = calculateNextReview(flashcards[cardIndex], quality);
  saveToStorage();

  // Log for heatmap
  incrementReviewCount();

  // Move to next card or end session
  if (currentStudyIndex < studyDeck.length - 1) {
    nextCard();
  } else {
    showToast("🎉 Session complete! Great job!", "success");
    closeStudySession();
    updateFlashcardsDisplay();
  }
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 8: IMPORT / EXPORT
// ══════════════════════════════════════════════════════════════════════
async function importCards() {
  if (window.electronAPI) {
    const result = await window.electronAPI.importCSV();
    if (!result) return;

    let imported = [];

    if (result.ext === '.txt') {
      // Anki tab-separated format
      const lines = result.content.split('\n').filter(l => l.trim());
      imported = lines.map(line => {
        const parts = line.split('\t');
        return {
          id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
          title: (parts[0] || '').substring(0, 60),
          front: parts[0] || '',
          back: parts[1] || '',
          createdAt: new Date().toISOString()
        };
      });
    } else if (Papa) {
      // CSV format
      const parsed = Papa.parse(result.content, { header: true, skipEmptyLines: true });
      imported = parsed.data.map(row => ({
        id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
        title: row.title || row.Title || row.front || (row.Front || '').substring(0, 60),
        front: row.front || row.Front || row.question || row.Question || '',
        back: row.back || row.Back || row.answer || row.Answer || '',
        createdAt: new Date().toISOString()
      }));
    } else {
      showToast("CSV parsing library not available", "error");
      return;
    }

    if (imported.length === 0) {
      showToast("No valid cards found in file", "error");
      return;
    }

    flashcards = [...flashcards, ...imported];
    saveToStorage();
    updateFlashcardsDisplay();
    showToast(`📥 Imported ${imported.length} cards from ${result.fileName}`, "success");
  } else {
    showToast("Import is only available in the desktop app", "info");
  }
}

async function exportCards() {
  if (flashcards.length === 0) {
    showToast("No flashcards to export!", "error");
    return;
  }

  const csvHeader = 'title,front,back\n';
  const csvRows = flashcards.map(c => {
    return `"${(c.title || '').replace(/"/g, '""')}","${(c.front || '').replace(/"/g, '""')}","${(c.back || '').replace(/"/g, '""')}"`;
  }).join('\n');
  const csvContent = csvHeader + csvRows;

  if (window.electronAPI) {
    const saved = await window.electronAPI.exportCSV(csvContent);
    if (saved) {
      showToast(`📤 Exported ${flashcards.length} cards`, "success");
    }
  } else {
    // Browser fallback: download
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'engram-flashcards.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast(`📤 Exported ${flashcards.length} cards`, "success");
  }
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 9: GITHUB-STYLE HEATMAP
// ══════════════════════════════════════════════════════════════════════
function incrementReviewCount() {
  const today = new Date().toISOString().split('T')[0];
  reviewLog[today] = (reviewLog[today] || 0) + 1;
  saveReviewLog();
  renderHeatmap();
}

function saveReviewLog() {
  if (window.electronAPI) {
    window.electronAPI.saveReviewLog(reviewLog);
  } else {
    localStorage.setItem("reviewLog", JSON.stringify(reviewLog));
  }
}

function renderHeatmap() {
  const grid = document.getElementById('heatmapGrid');
  const monthsRow = document.getElementById('heatmapMonths');
  const streakInfo = document.getElementById('streakInfo');
  if (!grid) return;

  grid.innerHTML = '';
  monthsRow.innerHTML = '';

  // Generate 52 weeks × 7 days (364 days)
  const today = new Date();
  const totalDays = 364;
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - totalDays + 1);

  // Align to start on a Sunday
  const dayOfWeek = startDate.getDay();
  startDate.setDate(startDate.getDate() - dayOfWeek);

  // Find max for color scaling
  const values = Object.values(reviewLog);
  const maxCount = Math.max(1, ...values);

  // Track months for labels
  let lastMonth = -1;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Calculate streak
  let streak = 0;
  const checkDate = new Date(today);
  while (true) {
    const dateStr = checkDate.toISOString().split('T')[0];
    if (reviewLog[dateStr] && reviewLog[dateStr] > 0) {
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }

  // Total reviews
  const totalReviews = values.reduce((sum, v) => sum + v, 0);

  streakInfo.innerHTML = `
    <span><span class="streak-count">🔥 ${streak}</span> day streak</span>
    &nbsp;·&nbsp;
    <span>${totalReviews} total reviews</span>
  `;

  // Generate cells
  const totalCells = 53 * 7; // 53 weeks
  const cellDate = new Date(startDate);

  // Track months for proper label widths
  const monthStartColumns = [];

  for (let i = 0; i < totalCells; i++) {
    const col = Math.floor(i / 7);
    const dateStr = cellDate.toISOString().split('T')[0];
    const count = reviewLog[dateStr] || 0;

    // Month label tracking
    if (i % 7 === 0 && cellDate.getMonth() !== lastMonth) {
      monthStartColumns.push({ month: monthNames[cellDate.getMonth()], col });
      lastMonth = cellDate.getMonth();
    }

    // Determine level
    let level = 0;
    if (count > 0) {
      const ratio = count / maxCount;
      if (ratio <= 0.25) level = 1;
      else if (ratio <= 0.5) level = 2;
      else if (ratio <= 0.75) level = 3;
      else level = 4;
    }

    const cell = document.createElement('div');
    cell.className = 'heatmap-cell';
    cell.setAttribute('data-level', level);
    cell.setAttribute('data-date', dateStr);
    cell.setAttribute('data-count', count);
    cell.title = `${dateStr}: ${count} review${count !== 1 ? 's' : ''}`;

    // Tooltip on hover
    cell.addEventListener('mouseenter', showHeatmapTooltip);
    cell.addEventListener('mouseleave', hideHeatmapTooltip);

    grid.appendChild(cell);
    cellDate.setDate(cellDate.getDate() + 1);
  }

  // Render month labels
  monthStartColumns.forEach((m, i) => {
    const nextCol = i < monthStartColumns.length - 1 ? monthStartColumns[i + 1].col : 53;
    const width = (nextCol - m.col) * 15; // approx cell width + gap
    const span = document.createElement('span');
    span.textContent = m.month;
    span.style.width = width + 'px';
    monthsRow.appendChild(span);
  });
}

let tooltipEl = null;

function showHeatmapTooltip(e) {
  const cell = e.target;
  const date = cell.getAttribute('data-date');
  const count = cell.getAttribute('data-count');

  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'heatmap-tooltip';
    document.body.appendChild(tooltipEl);
  }

  tooltipEl.textContent = `${count} review${count !== '1' ? 's' : ''} on ${date}`;
  tooltipEl.style.display = 'block';

  const rect = cell.getBoundingClientRect();
  tooltipEl.style.left = (rect.left + rect.width / 2) + 'px';
  tooltipEl.style.top = rect.top + 'px';
}

function hideHeatmapTooltip() {
  if (tooltipEl) tooltipEl.style.display = 'none';
}

// ══════════════════════════════════════════════════════════════════════
// FEATURE 10: SETTINGS & AI GENERATION (BYOK)
// ══════════════════════════════════════════════════════════════════════
let appSettings = { provider: 'gemini', geminiKey: '', openaiKey: '' };

async function loadSettings() {
  if (window.electronAPI && window.electronAPI.loadSettings) {
    appSettings = await window.electronAPI.loadSettings();
  }
}

function saveSettings() {
  if (window.electronAPI && window.electronAPI.saveSettings) {
    window.electronAPI.saveSettings(appSettings);
  }
}

function setupSettings() {
  const modal = document.getElementById('settingsModal');
  const providerSelect = document.getElementById('aiProvider');
  const geminiKeyGroup = document.getElementById('geminiKeyGroup');
  const openaiKeyGroup = document.getElementById('openaiKeyGroup');
  const geminiKeyInput = document.getElementById('geminiApiKey');
  const openaiKeyInput = document.getElementById('openaiApiKey');
  const validationResult = document.getElementById('validationResult');

  // Open settings
  document.getElementById('settingsBtn').addEventListener('click', async () => {
    await loadSettings();
    providerSelect.value = appSettings.provider || 'gemini';
    geminiKeyInput.value = appSettings.geminiKey || '';
    openaiKeyInput.value = appSettings.openaiKey || '';
    updateProviderUI();
    validationResult.className = 'validation-result';
    validationResult.textContent = '';
    modal.classList.add('active');
  });

  // Close settings
  document.getElementById('closeSettings').addEventListener('click', () => {
    modal.classList.remove('active');
  });

  // Click outside to close
  modal.querySelector('.settings-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) modal.classList.remove('active');
  });

  // Provider toggle
  providerSelect.addEventListener('change', updateProviderUI);

  function updateProviderUI() {
    const p = providerSelect.value;
    geminiKeyGroup.style.display = p === 'gemini' ? '' : 'none';
    openaiKeyGroup.style.display = p === 'openai' ? '' : 'none';
  }

  // Toggle key visibility
  document.getElementById('toggleGeminiKey').addEventListener('click', () => {
    const t = geminiKeyInput.type === 'password' ? 'text' : 'password';
    geminiKeyInput.type = t;
  });
  document.getElementById('toggleOpenaiKey').addEventListener('click', () => {
    const t = openaiKeyInput.type === 'password' ? 'text' : 'password';
    openaiKeyInput.type = t;
  });

  // Validate key
  document.getElementById('validateKeyBtn').addEventListener('click', async () => {
    const provider = providerSelect.value;
    const key = provider === 'gemini' ? geminiKeyInput.value.trim() : openaiKeyInput.value.trim();

    if (!key) {
      validationResult.className = 'validation-result error';
      validationResult.textContent = '⚠️ Please enter an API key first.';
      return;
    }

    validationResult.className = 'validation-result';
    validationResult.style.display = 'block';
    validationResult.textContent = '⏳ Validating...';

    const result = await window.electronAPI.validateApiKey({ provider, key });
    if (result.valid) {
      validationResult.className = 'validation-result success';
      validationResult.textContent = '✅ API key is valid!';
    } else {
      validationResult.className = 'validation-result error';
      validationResult.textContent = `❌ Invalid: ${result.error}`;
    }
  });

  // Save settings
  document.getElementById('saveSettingsBtn').addEventListener('click', () => {
    appSettings.provider = providerSelect.value;
    appSettings.geminiKey = geminiKeyInput.value.trim();
    appSettings.openaiKey = openaiKeyInput.value.trim();
    saveSettings();
    modal.classList.remove('active');
    showToast('⚙️ Settings saved!', 'success');
  });

  // Backup
  document.getElementById('backupBtn').addEventListener('click', async () => {
    const ok = await window.electronAPI.exportBackup();
    if (ok) showToast('💾 Backup saved!', 'success');
  });

  // Restore
  document.getElementById('restoreBtn').addEventListener('click', async () => {
    const result = await window.electronAPI.importBackup();
    if (result) {
      showToast(`♻️ Restored ${result.cardCount} cards! Reloading...`, 'success');
      await loadFlashcards();
      await loadReviewLog();
      renderHeatmap();
      modal.classList.remove('active');
    }
  });
}

function setupMagicCreate() {
  const btn = document.getElementById('magicGenerateBtn');
  const topicInput = document.getElementById('magicTopic');
  const countSelect = document.getElementById('magicCount');
  const status = document.getElementById('magicStatus');

  // Collapsible toggle
  document.getElementById('magicCreateToggle').addEventListener('click', () => {
    document.getElementById('magicCreateSection').classList.toggle('collapsed');
  });

  btn.addEventListener('click', async () => {
    const topic = topicInput.value.trim();
    if (!topic) {
      status.className = 'magic-status error';
      status.textContent = '⚠️ Please enter a topic or paste some text.';
      return;
    }

    // Get the active key
    await loadSettings();
    const provider = appSettings.provider;
    const key = provider === 'gemini' ? appSettings.geminiKey : appSettings.openaiKey;

    if (!key) {
      status.className = 'magic-status error';
      status.textContent = '🔑 No API key set. Click the ⚙️ gear icon to add one.';
      return;
    }

    // Disable button and show loading
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Generating...';
    status.className = 'magic-status';
    status.textContent = '✨ AI is creating your flashcards...';

    try {
      const count = parseInt(countSelect.value);
      const result = await window.electronAPI.aiGenerateCards({ provider, key, topic, count });

      if (!result.success) {
        throw new Error(result.error);
      }

      // Add generated cards to our deck
      const newCards = result.cards.map(c => ({
        id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
        title: c.title || 'Untitled',
        front: c.front || '',
        back: c.back || '',
        createdAt: new Date().toISOString(),
        interval: 0,
        repetitions: 0,
        easeFactor: 2.5,
        nextReviewDate: null
      }));

      flashcards = [...flashcards, ...newCards];
      saveToStorage();
      updateFlashcardsDisplay();

      status.className = 'magic-status success';
      status.textContent = `✅ Created ${newCards.length} cards! Scroll down to see them.`;
      topicInput.value = '';

    } catch (err) {
      const msg = err.message || '';
      if (msg.includes('RATE_LIMIT') || msg.includes('429') || msg.includes('quota')) {
        status.className = 'magic-status error';
        status.textContent = '⏳ Whoa, slow down! The AI needs a 1-minute break.';
        // Cooldown — keep button disabled for 60s
        let seconds = 60;
        btn.innerHTML = `<i class="fas fa-clock"></i> Wait ${seconds}s`;
        const timer = setInterval(() => {
          seconds--;
          if (seconds <= 0) {
            clearInterval(timer);
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-bolt"></i> Generate Cards';
            status.textContent = '✅ Ready to generate again!';
            status.className = 'magic-status success';
          } else {
            btn.innerHTML = `<i class="fas fa-clock"></i> Wait ${seconds}s`;
          }
        }, 1000);
        return; // skip the finally re-enable
      }
      status.className = 'magic-status error';
      status.textContent = `❌ Error: ${msg}`;
    } finally {
      if (!btn.innerHTML.includes('Wait')) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-bolt"></i> Generate Cards';
      }
    }
  });
}

// ══════════════════════════════════════════════════════════════════════
// CORE FUNCTIONS (UPDATED)
// ══════════════════════════════════════════════════════════════════════

function saveFlashcard() {
  const title = document.getElementById("flashcardTitle").value.trim();
  const front = document.getElementById("flashcardFront").value.trim();
  const back = document.getElementById("flashcardBack").value.trim();

  if (!title || !front || !back) {
    showToast("Please fill in all required fields", "error");
    return;
  }

  const newFlashcard = {
    id: Date.now().toString(),
    title,
    front,
    back,
    createdAt: new Date().toISOString(),
    // SRS fields
    interval: 0,
    repetitions: 0,
    easeFactor: 2.5,
    nextReviewDate: null
  };

  flashcards.push(newFlashcard);
  saveToStorage();
  updateFlashcardsDisplay();
  clearForm();
  showToast("Flashcard saved successfully!", "success");
}

function showToast(message, type = "") {
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3000);
}

function clearForm() {
  document.getElementById("flashcardTitle").value = "";
  document.getElementById("flashcardFront").value = "";
  document.getElementById("flashcardBack").value = "";
}

function saveToStorage() {
  if (window.electronAPI) {
    window.electronAPI.saveFlashcards(flashcards);
  } else {
    localStorage.setItem("flashcards", JSON.stringify(flashcards));
  }
  updateStats();
}

function updateStats() {
  const count = flashcards.length;
  const dueCount = getDueCards().length;
  statsDisplay.textContent = `${count} flashcard${count !== 1 ? "s" : ""}`;
  if (dueCount > 0) {
    statsDisplay.textContent += ` · ${dueCount} due`;
  }
}

function updateFlashcardsDisplay() {
  if (flashcards.length === 0) {
    showEmptyStateWithDecks();
    return;
  }

  flashcardsContainer.innerHTML = "";

  flashcards.forEach((card) => {
    card = initSRSFields(card);
    const srsStatus = getCardSRSStatus(card);
    const flashcardElement = document.createElement("div");
    flashcardElement.className = "flashcard";
    flashcardElement.dataset.id = card.id;

    // SRS badge
    let badgeLabel = '';
    if (srsStatus === 'due') badgeLabel = 'Due';
    else if (srsStatus === 'mastered') badgeLabel = 'Mastered';
    else if (card.nextReviewDate) {
      const days = Math.ceil((new Date(card.nextReviewDate) - new Date()) / (1000 * 60 * 60 * 24));
      badgeLabel = days === 1 ? 'Tomorrow' : `${days}d`;
    }

    flashcardElement.innerHTML = `
      ${badgeLabel ? `<div class="srs-badge ${srsStatus}">${badgeLabel}</div>` : ''}
      <div class="flashcard-content">
        <div class="flashcard-front">
          <h3 class="flashcard-title">${escapeHtml(card.title)}</h3>
          <div class="flashcard-body">${renderMarkdown(card.front)}</div>
        </div>
        <div class="flashcard-actions">
          <button class="edit-btn" title="Edit"><i class="fas fa-edit"></i></button>
          <button class="delete-btn" title="Delete"><i class="fas fa-trash"></i></button>
          <button class="study-btn" title="Study"><i class="fas fa-graduation-cap"></i></button>
        </div>
      </div>
    `;

    flashcardsContainer.appendChild(flashcardElement);

    flashcardElement.querySelector(".edit-btn").addEventListener("click", () => editFlashcard(card.id));
    flashcardElement.querySelector(".delete-btn").addEventListener("click", () => deleteFlashcard(card.id));
    flashcardElement.querySelector(".study-btn").addEventListener("click", () => startStudySession([card]));
  });
}

// ── Starter Decks (Empty State) ─────────────────────────────────────
async function showEmptyStateWithDecks() {
  let decksHtml = '';

  // Try to load starter decks
  if (window.electronAPI && window.electronAPI.getStarterDecks) {
    try {
      const decks = await window.electronAPI.getStarterDecks();
      if (decks.length > 0) {
        const icons = {
          'js-basics.json': { emoji: '⚡', color: '#f7df1e', label: 'JavaScript' },
          'spanish-essentials.json': { emoji: '🇪🇸', color: '#ef4444', label: 'Language' },
          'world-capitals.json': { emoji: '🌍', color: '#3b82f6', label: 'Geography' }
        };
        const deckCards = decks.map(d => {
          const meta = icons[d.fileName] || { emoji: '📚', color: '#6366f1', label: 'Deck' };
          return `
            <div class="starter-deck-card" data-filename="${d.fileName}" style="--deck-accent: ${meta.color}">
              <div class="starter-deck-emoji">${meta.emoji}</div>
              <div class="starter-deck-info">
                <span class="starter-deck-label">${meta.label}</span>
                <h4>${d.name}</h4>
                <span class="starter-deck-count">${d.cardCount} cards</span>
              </div>
              <i class="fas fa-download starter-deck-action"></i>
            </div>
          `;
        }).join('');

        decksHtml = `
          <div class="starter-decks-divider">
            <span>or load a starter deck</span>
          </div>
          <div class="starter-decks-grid">
            ${deckCards}
          </div>
        `;
      }
    } catch (e) { /* ignore */ }
  }

  flashcardsContainer.innerHTML = `
    <div class="empty-state">
      <i class="fas fa-layer-group"></i>
      <h3>No Flashcards Yet</h3>
      <p>Create your first flashcard above to get started!</p>
      ${decksHtml}
    </div>
  `;

  // Attach click handlers to starter deck cards
  flashcardsContainer.querySelectorAll('.starter-deck-card').forEach(el => {
    el.addEventListener('click', () => loadStarterDeck(el.dataset.filename));
  });
}

async function loadStarterDeck(fileName) {
  if (!window.electronAPI) return;
  try {
    const cards = await window.electronAPI.loadStarterDeck(fileName);
    if (cards.length === 0) {
      showToast("Could not load deck", "error");
      return;
    }
    flashcards = [...flashcards, ...cards];
    saveToStorage();
    updateFlashcardsDisplay();
    showToast(`📚 Loaded ${cards.length} cards! Try "Study All" to begin.`, "success");
  } catch (e) {
    showToast("Failed to load starter deck", "error");
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function editFlashcard(id) {
  const card = flashcards.find((c) => c.id === id);
  if (!card) return;
  document.getElementById("flashcardTitle").value = card.title;
  document.getElementById("flashcardFront").value = card.front;
  document.getElementById("flashcardBack").value = card.back;

  flashcards = flashcards.filter((c) => c.id !== id);
  saveToStorage();
  updateFlashcardsDisplay();
}

function deleteFlashcard(id) {
  if (confirm("Are you sure you want to delete this flashcard?")) {
    flashcards = flashcards.filter((card) => card.id !== id);
    saveToStorage();
    updateFlashcardsDisplay();
    showToast("Flashcard deleted", "success");
  }
}

// ── Study Session ───────────────────────────────────────────────────
function startStudyAll() {
  if (flashcards.length === 0) {
    showToast("No flashcards to study!", "error");
    return;
  }
  startStudySession(shuffleArray(flashcards));
}

function reviewDueCards() {
  const due = getDueCards();
  if (due.length === 0) {
    showToast("🎉 No cards due for review! You're all caught up!", "success");
    return;
  }
  startStudySession(shuffleArray(due));
}

function startStudySession(deck) {
  if (deck.length === 0) return;
  studyDeck = deck;
  currentStudyIndex = 0;
  isFlipped = false;
  studyMode.classList.add("active");
  showStudyCard();
}

function showStudyCard() {
  const card = studyDeck[currentStudyIndex];
  if (!card) return;

  studyCard.classList.remove("flipped");
  isFlipped = false;
  srsButtons.classList.remove('visible');

  document.getElementById("studyFrontTitle").textContent = card.title;
  document.getElementById("studyFrontContent").innerHTML = renderMarkdown(card.front);
  document.getElementById("studyBackContent").innerHTML = renderMarkdown(card.back);

  studyCounter.textContent = `${currentStudyIndex + 1} / ${studyDeck.length}`;

  // Update interval labels based on current card SRS state
  const c = initSRSFields({ ...card });
  updateSRSIntervalLabels(c);
}

function updateSRSIntervalLabels(card) {
  const buttons = document.querySelectorAll('.srs-btn');
  const qualities = [0, 3, 4, 5];
  const labels = [];
  qualities.forEach((q, i) => {
    const simulated = calculateNextReview({ ...card }, q);
    const interval = simulated.interval;
    let label;
    if (interval === 0) label = '<1m';
    else if (interval === 1) label = '1d';
    else if (interval < 30) label = `${interval}d`;
    else if (interval < 365) label = `${Math.round(interval / 30)}mo`;
    else label = `${(interval / 365).toFixed(1)}y`;
    buttons[i].querySelector('.srs-interval').textContent = label;
  });
}

function flipStudyCard() {
  studyCard.classList.toggle("flipped");
  isFlipped = !isFlipped;
  if (isFlipped) {
    srsButtons.classList.add('visible');
  } else {
    srsButtons.classList.remove('visible');
  }
}

function prevCard() {
  if (currentStudyIndex > 0) {
    currentStudyIndex--;
    showStudyCard();
  }
}

function nextCard() {
  if (currentStudyIndex < studyDeck.length - 1) {
    currentStudyIndex++;
    showStudyCard();
  }
}

function closeStudySession() {
  studyMode.classList.remove("active");
  studyCard.classList.remove("flipped");
  isFlipped = false;
  srsButtons.classList.remove('visible');
  updateFlashcardsDisplay();
}