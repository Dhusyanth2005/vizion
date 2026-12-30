import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
})

contextBridge.exposeInMainWorld('recorderAPI', {
  getProject: () => ipcRenderer.invoke('recorder:getProject'),
  saveProject: (projectJson: string) => ipcRenderer.invoke('recorder:saveProject', projectJson),
  showInFolder: (filePath: string) => ipcRenderer.invoke('recorder:showInFolder', filePath),
  openFile: (filePath: string) => ipcRenderer.invoke('recorder:openFile', filePath),
  openFolder: () => ipcRenderer.invoke('recorder:openFolder'),
  exportMp4: (project: any) => ipcRenderer.invoke('recorder:exportMp4', project),
  onExportProgress: (cb: (pct: number) => void) => {
    const handler = (_e: any, pct: number) => cb(pct)
    ipcRenderer.on('recorder:exportProgress', handler)
    return () => ipcRenderer.removeListener('recorder:exportProgress', handler)
  },
  windowAction: (action: 'minimize' | 'maximize' | 'close') =>
    ipcRenderer.invoke('recorder:windowAction', action),
  onProjectLoaded: (cb: (data: any) => void) => {
    const handler = (_e: any, data: any) => cb(data)
    ipcRenderer.on('recorder:projectLoaded', handler)
    return () => ipcRenderer.removeListener('recorder:projectLoaded', handler)
  },
})
