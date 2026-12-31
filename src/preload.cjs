const { contextBridge, ipcRenderer } = require('electron');

// Chromium reuses the mouse pointer ID. Identify each press separately so a
// late host cancellation cannot release the next press on the same pointer.
let sequence = 0, activeDrag = null;
contextBridge.exposeInMainWorld('evan', {
  dragStart: point => {
    if (activeDrag !== null) return;
    activeDrag = ++sequence;
    ipcRenderer.send('pet:drag-start', point, activeDrag);
  },
  dragMove: point => {
    if (activeDrag !== null) ipcRenderer.send('pet:drag-move', point, activeDrag);
  },
  dragEnd: point => {
    if (activeDrag === null) return;
    ipcRenderer.send('pet:drag-end', point, activeDrag);
    activeDrag = null;
  },
  onDragCancelled: callback => {
    ipcRenderer.on('pet:drag-cancelled', (_event, id) => {
      if (activeDrag === null || id !== activeDrag) return;
      activeDrag = null;
      callback();
    });
  },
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
