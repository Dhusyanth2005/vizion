import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
  getInstalledApps: () => ipcRenderer.invoke('launchpad:apps'),
  launchApp: (appId: string) => ipcRenderer.invoke('launchpad:launch', appId),
  close: () => ipcRenderer.invoke('window:closeLaunchpad'),
  getWinPos: () => ipcRenderer.invoke('launchpad:getPos'),
  moveWin: (x: number, y: number) => ipcRenderer.send('launchpad:move', x, y),
  refreshBackdrop: () => ipcRenderer.invoke('launchpad:refreshBackdrop'),
  getPinned: () => ipcRenderer.invoke('pinned:get'),
  pinApp: (item: { key: string; name: string; appId: string; icon: string }) =>
    ipcRenderer.invoke('pinned:addMeta', item),
  unpinApp: (key: string) => ipcRenderer.invoke('pinned:remove', key),
  onPinnedUpdate: (cb: (keys: string[]) => void) => {
    ipcRenderer.on('launchpad:pinned:update', (_e, keys) => cb(keys))
  },
  onOpened: (cb: () => void) => {
    ipcRenderer.on('launchpad:opened', () => cb())
  },
  onClosed: (cb: () => void) => {
    ipcRenderer.on('launchpad:closed', () => cb())
  },
  getBackdropWallpaper: () => ipcRenderer.invoke('backdrop:get'),
  onBackdropWallpaper: (cb: (data: any) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('backdrop:wallpaper', fn)
    return () => ipcRenderer.removeListener('backdrop:wallpaper', fn)
  },
})
