import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
  restartApp: () => ipcRenderer.invoke('app:restart'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  openExternal: (url: string) => ipcRenderer.invoke('system:openExternal', url),
  getUpdateStatus: () => ipcRenderer.invoke('updater:getStatus'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (cb: (status: any) => void) => {
    const fn = (_e: any, s: any) => cb(s)
    ipcRenderer.on('updater:status', fn)
    return () => ipcRenderer.removeListener('updater:status', fn)
  },
  pickWallpaper: (kind: 'image' | 'video') => ipcRenderer.invoke('wallpaper:pick', kind),
  getWallpaperThumb: (path: string, type: 'image' | 'video') => ipcRenderer.invoke('wallpaper:thumb', { path, type }),
  applyWallpaper: (payload: { mode: 'system' | 'image' | 'video'; path?: string }) => ipcRenderer.invoke('wallpaper:apply', payload),
  syncWallpaper: () => ipcRenderer.invoke('wallpaper:sync'),
  getWallpaperStatus: () => ipcRenderer.invoke('wallpaper:getStatus'),
  onWallpaperStatus: (cb: (status: { mode: string; paused: boolean; reason: string }) => void) => {
    const fn = (_e: any, s: any) => cb(s)
    ipcRenderer.on('wallpaper:status', fn)
    return () => ipcRenderer.removeListener('wallpaper:status', fn)
  },
  pickRecorderDir: () => ipcRenderer.invoke('recorder:pickDir'),
  openRecorderFolder: () => ipcRenderer.invoke('recorder:openFolder'),
  listRecordings: () => ipcRenderer.invoke('recorder:list'),
  deleteRecording: (path: string) => ipcRenderer.invoke('recorder:deleteFile', path),
  openRecordingEditor: (videoPath: string) => ipcRenderer.invoke('recorder:openEditor', videoPath),
})
