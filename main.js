const { app, BrowserWindow, ipcMain, globalShortcut, dialog, nativeTheme, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');

// Data file paths
const dataPath = path.join(app.getPath('userData'), 'flashcards.json');
const reviewLogPath = path.join(app.getPath('userData'), 'review-log.json');
const imagesDir = path.join(app.getPath('userData'), 'images');

// Ensure images directory exists
if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
}

let mainWindow = null;
let isWidgetMode = false;
let originalBounds = null;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 900,
        minWidth: 400,
        minHeight: 300,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        icon: path.join(__dirname, 'icon.ico'),
        frame: true,
        show: false
    });

    mainWindow.loadFile('index.html');
    mainWindow.once('ready-to-show', () => mainWindow.show());

    // Register global shortcuts
    globalShortcut.register('CommandOrControl+Shift+F', () => {
        const clipText = clipboard.readText();
        mainWindow.webContents.send('global-shortcut-new-card', clipText);
        mainWindow.show();
        mainWindow.focus();
    });

    globalShortcut.register('CommandOrControl+Shift+S', () => {
        mainWindow.webContents.send('global-shortcut-study');
        mainWindow.show();
        mainWindow.focus();
    });
}

// ── Flashcard CRUD ──────────────────────────────────────────────────────
ipcMain.on('save-flashcards', (event, data) => {
    fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
});

ipcMain.handle('load-flashcards', async () => {
    if (fs.existsSync(dataPath)) {
        const raw = fs.readFileSync(dataPath, 'utf-8');
        const data = JSON.parse(raw);
        if (data.length > 0) return data;
    }
    // First run: auto-load welcome deck
    const welcomePath = path.join(__dirname, 'starter-decks', 'welcome.json');
    if (fs.existsSync(welcomePath)) {
        const welcome = JSON.parse(fs.readFileSync(welcomePath, 'utf-8'));
        fs.writeFileSync(dataPath, JSON.stringify(welcome, null, 2));
        return welcome;
    }
    return [];
});

// ── Starter Decks ───────────────────────────────────────────────────
const starterDecksDir = path.join(__dirname, 'starter-decks');

ipcMain.handle('get-starter-decks', async () => {
    if (!fs.existsSync(starterDecksDir)) return [];
    const files = fs.readdirSync(starterDecksDir).filter(f => f.endsWith('.json'));
    return files.map(f => {
        const name = f.replace('.json', '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        const data = JSON.parse(fs.readFileSync(path.join(starterDecksDir, f), 'utf-8'));
        return { fileName: f, name, cardCount: data.length };
    });
});

ipcMain.handle('load-starter-deck', async (event, fileName) => {
    const filePath = path.join(starterDecksDir, fileName);
    if (!fs.existsSync(filePath)) return [];
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
});

// ── Review Log (Heatmap) ────────────────────────────────────────────────
ipcMain.on('save-review-log', (event, data) => {
    fs.writeFileSync(reviewLogPath, JSON.stringify(data, null, 2));
});

ipcMain.handle('load-review-log', async () => {
    if (fs.existsSync(reviewLogPath)) {
        const data = fs.readFileSync(reviewLogPath, 'utf-8');
        return JSON.parse(data);
    }
    return {};
});

// ── Widget Mode ─────────────────────────────────────────────────────────
ipcMain.handle('toggle-widget-mode', async () => {
    if (!isWidgetMode) {
        originalBounds = mainWindow.getBounds();

        // Exit fullscreen / maximized state first
        if (mainWindow.isFullScreen()) {
            mainWindow.setFullScreen(false);
            // Wait a tick for the transition to complete
            await new Promise(r => setTimeout(r, 300));
        }
        if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
            await new Promise(r => setTimeout(r, 150));
        }

        mainWindow.setAlwaysOnTop(true);
        mainWindow.setSize(380, 280);
        mainWindow.setPosition(
            require('electron').screen.getPrimaryDisplay().workAreaSize.width - 400,
            20
        );
        isWidgetMode = true;
    } else {
        mainWindow.setAlwaysOnTop(false);
        if (originalBounds) {
            mainWindow.setBounds(originalBounds);
        } else {
            mainWindow.setSize(1200, 900);
            mainWindow.center();
        }
        isWidgetMode = false;
    }
    return isWidgetMode;
});

// ── Drag & Drop Image Save ──────────────────────────────────────────────
ipcMain.handle('save-dropped-image', async (event, filePath) => {
    const ext = path.extname(filePath);
    const fileName = `img_${Date.now()}${ext}`;
    const destPath = path.join(imagesDir, fileName);
    fs.copyFileSync(filePath, destPath);
    return destPath;
});

ipcMain.handle('get-image-path', async (event, savedPath) => {
    if (fs.existsSync(savedPath)) {
        return savedPath;
    }
    return null;
});

// ── Theme ───────────────────────────────────────────────────────────────
ipcMain.handle('get-system-theme', async () => {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
});

// ── Import / Export CSV ─────────────────────────────────────────────────
ipcMain.handle('import-csv', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Import Flashcards',
        filters: [
            { name: 'CSV Files', extensions: ['csv'] },
            { name: 'Text Files (Anki)', extensions: ['txt'] },
            { name: 'All Files', extensions: ['*'] }
        ],
        properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) return null;

    const content = fs.readFileSync(result.filePaths[0], 'utf-8');
    const ext = path.extname(result.filePaths[0]).toLowerCase();
    return { content, ext, fileName: path.basename(result.filePaths[0]) };
});

ipcMain.handle('export-csv', async (event, csvContent) => {
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Flashcards',
        defaultPath: 'engram-flashcards.csv',
        filters: [
            { name: 'CSV Files', extensions: ['csv'] },
            { name: 'Text Files (Anki)', extensions: ['txt'] }
        ]
    });

    if (result.canceled) return false;

    fs.writeFileSync(result.filePath, csvContent, 'utf-8');
    return true;
});

// ── JSON Backup ─────────────────────────────────────────────────────────
ipcMain.handle('export-backup', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Backup Your Deck',
        defaultPath: `engram-backup-${new Date().toISOString().split('T')[0]}.json`,
        filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (result.canceled) return false;

    const backup = {
        version: 1,
        exportedAt: new Date().toISOString(),
        flashcards: fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf-8')) : [],
        reviewLog: fs.existsSync(reviewLogPath) ? JSON.parse(fs.readFileSync(reviewLogPath, 'utf-8')) : {}
    };
    fs.writeFileSync(result.filePath, JSON.stringify(backup, null, 2), 'utf-8');
    return true;
});

ipcMain.handle('import-backup', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Restore Backup',
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
        properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    const raw = fs.readFileSync(result.filePaths[0], 'utf-8');
    const backup = JSON.parse(raw);

    if (backup.flashcards) {
        fs.writeFileSync(dataPath, JSON.stringify(backup.flashcards, null, 2));
    }
    if (backup.reviewLog) {
        fs.writeFileSync(reviewLogPath, JSON.stringify(backup.reviewLog, null, 2));
    }
    return { cardCount: (backup.flashcards || []).length };
});

// ── Settings ────────────────────────────────────────────────────────────
const settingsPath = path.join(app.getPath('userData'), 'settings.json');

ipcMain.on('save-settings', (event, data) => {
    fs.writeFileSync(settingsPath, JSON.stringify(data, null, 2));
});

ipcMain.handle('load-settings', async () => {
    if (fs.existsSync(settingsPath)) {
        return JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
    }
    return { provider: 'gemini', geminiKey: '', openaiKey: '' };
});

// ── AI Generation ───────────────────────────────────────────────────────
const https = require('https');
const http = require('http');

function makeRequest(url, options, postData) {
    return new Promise((resolve, reject) => {
        const lib = url.startsWith('https') ? https : http;
        const req = lib.request(url, options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try { resolve(JSON.parse(data)); }
                    catch (e) { reject(new Error('Invalid JSON response')); }
                } else {
                    let errMsg = `HTTP ${res.statusCode}: ${res.statusMessage}`;
                    try { errMsg = JSON.parse(data).error?.message || errMsg; } catch (e) { }
                    if (res.statusCode === 429) errMsg = 'RATE_LIMIT: ' + errMsg;
                    reject(new Error(errMsg));
                }
            });
        });
        req.on('error', reject);
        req.setTimeout(30000, () => { req.destroy(); reject(new Error('Request timed out')); });
        if (postData) req.write(postData);
        req.end();
    });
}

ipcMain.handle('validate-api-key', async (event, { provider, key }) => {
    try {
        if (provider === 'gemini') {
            const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`;
            await makeRequest(url, { method: 'GET' });
            return { valid: true };
        } else if (provider === 'openai') {
            const url = 'https://api.openai.com/v1/models';
            await makeRequest(url, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${key}` }
            });
            return { valid: true };
        }
        return { valid: false, error: 'Unknown provider' };
    } catch (err) {
        return { valid: false, error: err.message };
    }
});

ipcMain.handle('ai-generate-cards', async (event, { provider, key, topic, count }) => {
    // Robust parser — handles arrays, wrapped objects, markdown fences
    function parseAIResponse(text) {
        // Strip markdown fences if present
        let cleaned = text.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();

        let parsed;
        try {
            parsed = JSON.parse(cleaned);
        } catch (e) {
            // Try to extract JSON array from the text
            const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
            if (arrayMatch) {
                parsed = JSON.parse(arrayMatch[0]);
            } else {
                throw new Error('Could not parse AI response as JSON');
            }
        }

        // If it's already an array, use it
        if (Array.isArray(parsed)) return parsed.filter(c => c.front && c.back);

        // If it's an object with an array property (e.g. {flashcards: [...]})
        if (typeof parsed === 'object' && parsed !== null) {
            for (const key of Object.keys(parsed)) {
                if (Array.isArray(parsed[key])) {
                    return parsed[key].filter(c => c.front && c.back);
                }
            }
        }

        throw new Error('AI response was not in expected format');
    }

    const prompt = `Generate exactly ${count || 5} flashcards about: "${topic}"

Return ONLY a valid JSON array, no markdown fences, no explanation. Each object must have exactly these fields:
- "title": a short title (max 60 chars)
- "front": the question or prompt (use markdown formatting, code blocks with language tags if relevant)
- "back": the answer or explanation (use markdown: bold, lists, tables, code blocks as appropriate)

Example format:
[{"title":"What is X?","front":"Explain **X** in simple terms.","back":"**X** is...\\n\\n- Point 1\\n- Point 2"}]

Make the cards educational, varied in difficulty, and rich with markdown formatting.`;

    try {
        let cards;
        if (provider === 'gemini') {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`;
            const body = JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.7,
                    maxOutputTokens: 4096,
                    responseMimeType: "application/json"
                }
            });
            const result = await makeRequest(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            }, body);

            const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
            console.log('[AI] Gemini raw response text:', text?.substring(0, 500));
            if (!text) throw new Error('Empty response from Gemini');
            cards = parseAIResponse(text);

        } else if (provider === 'openai') {
            const url = 'https://api.openai.com/v1/chat/completions';
            const body = JSON.stringify({
                model: 'gpt-3.5-turbo',
                messages: [
                    { role: 'system', content: 'You are a flashcard generator. Return ONLY valid JSON arrays.' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.7,
                max_tokens: 4096
            });
            const result = await makeRequest(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${key}`
                }
            }, body);

            const text = result.choices?.[0]?.message?.content;
            console.log('[AI] OpenAI raw response text:', text?.substring(0, 500));
            if (!text) throw new Error('Empty response from OpenAI');
            cards = parseAIResponse(text);
        } else {
            return { success: false, error: 'Unknown provider' };
        }

        if (!cards || cards.length === 0) {
            return { success: false, error: 'AI returned no cards. Try rephrasing your topic.' };
        }
        console.log(`[AI] Successfully parsed ${cards.length} cards`);
        return { success: true, cards };

    } catch (err) {
        console.error('[AI] Generation error:', err.message);
        const msg = err.message || 'Unknown error';
        if (msg.includes('RATE_LIMIT') || msg.includes('429') || msg.includes('quota')) {
            return { success: false, error: 'RATE_LIMIT', detail: 'Too many requests. Please wait 60 seconds and try again.' };
        }
        return { success: false, error: msg };
    }
});

// ── App lifecycle ───────────────────────────────────────────────────────
app.whenReady().then(createWindow);

app.on('will-quit', () => {
    globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
});