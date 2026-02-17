const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Flashcard CRUD
    saveFlashcards: (data) => ipcRenderer.send('save-flashcards', data),
    loadFlashcards: () => ipcRenderer.invoke('load-flashcards'),

    // Review Log (Heatmap)
    saveReviewLog: (data) => ipcRenderer.send('save-review-log', data),
    loadReviewLog: () => ipcRenderer.invoke('load-review-log'),

    // Widget Mode
    toggleWidgetMode: () => ipcRenderer.invoke('toggle-widget-mode'),

    // Drag & Drop Images
    saveDroppedImage: (filePath) => ipcRenderer.invoke('save-dropped-image', filePath),
    getImagePath: (savedPath) => ipcRenderer.invoke('get-image-path', savedPath),

    // Theme
    getSystemTheme: () => ipcRenderer.invoke('get-system-theme'),

    // Import / Export
    importCSV: () => ipcRenderer.invoke('import-csv'),
    exportCSV: (csvContent) => ipcRenderer.invoke('export-csv', csvContent),

    // Global shortcuts (listen)
    onGlobalShortcutNewCard: (callback) => ipcRenderer.on('global-shortcut-new-card', (event, text) => callback(text)),
    onGlobalShortcutStudy: (callback) => ipcRenderer.on('global-shortcut-study', () => callback()),

    // Starter Decks
    getStarterDecks: () => ipcRenderer.invoke('get-starter-decks'),
    loadStarterDeck: (fileName) => ipcRenderer.invoke('load-starter-deck', fileName),

    // Settings
    saveSettings: (data) => ipcRenderer.send('save-settings', data),
    loadSettings: () => ipcRenderer.invoke('load-settings'),

    // AI Generation
    validateApiKey: (data) => ipcRenderer.invoke('validate-api-key', data),
    aiGenerateCards: (data) => ipcRenderer.invoke('ai-generate-cards', data),

    // Backup
    exportBackup: () => ipcRenderer.invoke('export-backup'),
    importBackup: () => ipcRenderer.invoke('import-backup'),
});