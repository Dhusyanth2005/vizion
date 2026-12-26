import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
  getWeather: () => ipcRenderer.invoke('system:weather'),
  setMouseIgnore: (ignore: boolean) => ipcRenderer.send('widgets:ignoreMouse', ignore),
  getBackdropWallpaper: () => ipcRenderer.invoke('backdrop:get'),
  onBackdropWallpaper: (cb: (data: { dataUrl: string; screenW: number; screenH: number; winX: number; winY: number } | null) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('backdrop:wallpaper', fn)
    return () => ipcRenderer.removeListener('backdrop:wallpaper', fn)
  },
})
