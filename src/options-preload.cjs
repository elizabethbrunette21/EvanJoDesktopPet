const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  read: () => ipcRenderer.invoke('options:read'),
  set: (key, value) => ipcRenderer.invoke('options:set', key, value),
  onChanged: callback => ipcRenderer.on('options:changed', (_event, value) => callback(value))
});
