const { contextBridge, ipcRenderer } = require('electron');

/**
 * Zero-server IPC bridge for Rishify Windows Desktop app.
 * Calls run inside Electron's Node main process (no CORS, no Cloudflare Worker, no login).
 */
contextBridge.exposeInMainWorld('rishifyDesktop', {
  isDesktop: true,
  search: (opts) => ipcRenderer.invoke('rishify:search', opts),
  suggest: (opts) => ipcRenderer.invoke('rishify:suggest', opts),
  resolve: (opts) => ipcRenderer.invoke('rishify:resolve', opts),
  radio: (opts) => ipcRenderer.invoke('rishify:radio', opts),
  playlist: (opts) => ipcRenderer.invoke('rishify:playlist', opts),
  saveToDownloads: (opts) => ipcRenderer.invoke('rishify:save-file', opts),
  pickDownloadFolder: () => ipcRenderer.invoke('rishify:pick-download-folder'),
  scanLocalAudio: (opts) => ipcRenderer.invoke('rishify:scan-local-audio', opts),
  spotifyImport: (opts) => ipcRenderer.invoke('rishify:spotify-import', opts),
  windowMinimize: () => ipcRenderer.invoke('rishify:window-minimize'),
  windowMaximize: () => ipcRenderer.invoke('rishify:window-maximize'),
  windowClose: () => ipcRenderer.invoke('rishify:window-close'),
});
