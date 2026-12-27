'use strict';

const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');

// Keep a global reference so windows aren't garbage-collected
const clockWindows = new Set();
let mainWindow;

const titleBar = {
  win32: {
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#151b24', symbolColor: '#9aa5b8', height: 36 },
  },
  darwin: { titleBarStyle: 'hiddenInset' },
}[process.platform] || {};

// ─── Main Window ──────────────────────────────────────────────────────────────
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0e1218',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    // Blend the title bar into the app; Linux keeps its normal frame
    ...titleBar,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile('index.html');

  // Open external links in the OS browser, not in Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── Floating Clock Windows ───────────────────────────────────────────────────
ipcMain.handle('spawn-clock', (_event, { name, x, y }) => {
  const win = new BrowserWindow({
    width: 180,
    height: 180,
    x: Math.round(x),
    y: Math.round(y),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false, // the tile draws its own
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile('clock.html', {
    query: { name },
  });

  clockWindows.add(win);
  win.on('closed', () => clockWindows.delete(win));

  return true;
});

// Allow clock windows to close themselves
ipcMain.on('close-window', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.close();
});

// ─── App Lifecycle ────────────────────────────────────────────────────────────
// Launching the app again brings the main window back, which matters when it
// was closed and only desktop clocks are left
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => {
  if (!mainWindow) return createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  // Remove the native menu bar entirely on all platforms
  Menu.setApplicationMenu(null);

  createMainWindow();

  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
