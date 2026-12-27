'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  // Main window: open a desktop clock with its top-left corner at x, y
  spawnClock: (name, x, y) => ipcRenderer.invoke('spawn-clock', { name, x, y }),
  // Desktop clock: close itself
  closeWindow: () => ipcRenderer.send('close-window'),
});
