import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
  getWeather: () => ipcRenderer.invoke('system:weather'),
  onWeatherUpdate: (cb: (text: string) => void) => {
    const fn = (_e: any, text: string) => cb(text)
    ipcRenderer.on('system:weather', fn)
    return () => ipcRenderer.removeListener('system:weather', fn)
  },
  getStats: () => ipcRenderer.invoke('system:stats'),
  getAppMemory: () => ipcRenderer.invoke('system:appMemory'),
  getRunningApps: () => ipcRenderer.invoke('taskbar:apps'),
  focusWindow: (hwnd: number) => ipcRenderer.invoke('taskbar:focus', hwnd),
  getScreenTime: () => ipcRenderer.invoke('screentime:get'),
  resetScreenTime: (scope?: 'today' | 'all') => ipcRenderer.invoke('screentime:reset', scope),
  openFocus: (mins: number, secLeft: number) => ipcRenderer.invoke('focus:open', mins, secLeft),
  onFocusSync: (cb: (s: { mins: number; secLeft: number; running: boolean }) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('focus:sync', fn)
    return () => ipcRenderer.removeListener('focus:sync', fn)
  },
  setMouseIgnore: (ignore: boolean) => ipcRenderer.send('widgets:ignoreMouse', ignore),
  getBackdropWallpaper: () => ipcRenderer.invoke('backdrop:get'),
  onBackdropWallpaper: (cb: (data: { dataUrl: string; screenW: number; screenH: number; winX: number; winY: number } | null) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('backdrop:wallpaper', fn)
    return () => ipcRenderer.removeListener('backdrop:wallpaper', fn)
  },
})
