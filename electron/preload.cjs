const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  isElectron: true,
  appVersion: '1.0.0',
  getEnv: (key) => ipcRenderer.sendSync('get-env', key),
  probeZktecoDevices: (devices) => ipcRenderer.invoke('zkteco:probe', devices),
  syncZktecoDevicesTcp: (devices) => ipcRenderer.invoke('zkteco:sync-tcp', devices),
  syncBioTime: (opts) => ipcRenderer.invoke('zkteco:biotime-sync', opts),
});
