const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('evan', {
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragMove: () => ipcRenderer.send('pet:drag-move'),
  dragEnd: drop => ipcRenderer.send('pet:drag-end', drop === true),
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
