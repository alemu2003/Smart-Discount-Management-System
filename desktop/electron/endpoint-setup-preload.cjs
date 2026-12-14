const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('sdmsEndpointSetup', {
  getCurrent: () => ipcRenderer.invoke('sdms:endpoint:get'),
  test: value => ipcRenderer.invoke('sdms:endpoint:test', value),
  save: value => ipcRenderer.invoke('sdms:endpoint:save', value)
})
