// Bridge between the desktop shell and the web app (exposed as window.desktop).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  info: () => ipcRenderer.invoke('desktop:info'),
  onCommand: (fn) => {
    const h = (_e, cmd, arg) => fn(cmd, arg);
    ipcRenderer.on('desktop:command', h);
    return () => ipcRenderer.removeListener('desktop:command', h);
  },
  onFullscreen: (fn) => {
    const h = (_e, v) => fn(v);
    ipcRenderer.on('desktop:fullscreen', h);
    return () => ipcRenderer.removeListener('desktop:fullscreen', h);
  },
  newWindow: (route) => ipcRenderer.send('desktop:new-window', route),
  spotlightCount: (q) => ipcRenderer.invoke('desktop:spotlight-count', q),
  spotlight: (items) => ipcRenderer.send('desktop:spotlight', items),
  chooseSnapshot: () => ipcRenderer.invoke('desktop:choose-snapshot'),
});
