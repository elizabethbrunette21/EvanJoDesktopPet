const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('evan', {
  dragStart: point => ipcRenderer.send('pet:drag-start', point),
  dragMove: point => ipcRenderer.send('pet:drag-move', point),
  dragEnd: point => ipcRenderer.send('pet:drag-end', point),
  onDragCancelled: callback => ipcRenderer.on('pet:drag-cancelled', () => callback()),
  setPassthrough: (value) => ipcRenderer.send('pet:passthrough', value),
  onCursor: (callback) => ipcRenderer.on('pet:cursor', (_event, point) => callback(point)),
  setAnimationAvailable: (value) => ipcRenderer.send('pet:animation-available', value),
  menu: () => ipcRenderer.send('pet:menu'),
  step: (delta, walking) => ipcRenderer.invoke('pet:step', delta, walking),
  finishWalk: id => ipcRenderer.send('pet:walk-finished', id),
  finishRest: id => ipcRenderer.send('pet:rest-finished', id),
  stop: () => ipcRenderer.send('pet:stop'),
  onSettings: (callback) => ipcRenderer.on('pet:settings', (_event, value) => callback(value)),
  onAction: (callback) => ipcRenderer.on('pet:action', (_event, value) => callback(value))
});
