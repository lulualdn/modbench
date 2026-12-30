'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('bench', {
  call: async (name, ...args) => {
    const r = await ipcRenderer.invoke('call', name, args);
    if (r.error) throw new Error(r.error);
    return r.value;
  },
  on: (ch, fn) => { if (['toast', 'inbox', 'changed', 'progress', 'state', 'lan', 'shared', 'friends', 'crash'].includes(ch)) ipcRenderer.on(ch, (_e, d) => fn(d)); },
  pathOf: (file) => webUtils.getPathForFile(file),
});
