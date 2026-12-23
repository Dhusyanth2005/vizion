import { contextBridge, ipcRenderer } from 'electron'

export interface WallpaperStatePayload {
  path: string
  fit: 'cover' | 'contain' | 'fill'
  muted: boolean
  volume: number
  speed: number
  paused: boolean
}

contextBridge.exposeInMainWorld('wallpaperAPI', {
  getState: () => ipcRenderer.invoke('wallpaper:getState'),
  onUpdate: (cb: (s: WallpaperStatePayload) => void) => {
    const fn = (_e: any, s: WallpaperStatePayload) => cb(s)
    ipcRenderer.on('wallpaper:update', fn)
    return () => ipcRenderer.removeListener('wallpaper:update', fn)
  },
  onPause: (cb: (paused: boolean) => void) => {
    const fn = (_e: any, p: boolean) => cb(p)
    ipcRenderer.on('wallpaper:pause', fn)
    return () => ipcRenderer.removeListener('wallpaper:pause', fn)
  },
})
