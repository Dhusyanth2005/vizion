import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  ...configBridge,
  // Media
  getCurrentMedia: ()              => ipcRenderer.invoke('media:current'),
  controlMedia:    (a: string)     => ipcRenderer.invoke('media:control', a),
  seekMedia:       (posSec: number) => ipcRenderer.invoke('media:seek', posSec),

  // Volume & Audio Devices
  getVolume:             ()           => ipcRenderer.invoke('volume:get'),
  setVolume:             (v: number)  => ipcRenderer.invoke('volume:set', v),
  getAudioDevices:       ()           => ipcRenderer.invoke('audio:devices'),
  setDefaultAudioDevice: (id: string) => ipcRenderer.invoke('audio:setDefault', id),
  getMicMuted:           ()           => ipcRenderer.invoke('mic:getMute'),
  setMicMuted:           (m: boolean) => ipcRenderer.invoke('mic:setMute', m),

  // Brightness
  getBrightness: ()           => ipcRenderer.invoke('brightness:get'),
  setBrightness: (v: number)  => ipcRenderer.invoke('brightness:set', v),

  // Power mode
  getPowerMode: ()              => ipcRenderer.invoke('power:get'),
  setPowerMode: (m: string)     => ipcRenderer.invoke('power:set', m),

  // Battery + Wi-Fi + Bluetooth + System
  getBattery:          ()                  => ipcRenderer.invoke('battery:status'),
  getWifiStatus:       ()                  => ipcRenderer.invoke('wifi:status'),
  setWifiEnabled:      (enabled: boolean)  => ipcRenderer.invoke('wifi:set', enabled),
  getBluetoothStatus:  ()                  => ipcRenderer.invoke('bluetooth:status'),
  setBluetoothEnabled: (enabled: boolean)  => ipcRenderer.invoke('bluetooth:set', enabled),
  getNightLight:       ()                  => ipcRenderer.invoke('nightlight:get'),
  setNightLight:       (enabled: boolean)  => ipcRenderer.invoke('nightlight:set', enabled),
  getSystemStats:      ()                  => ipcRenderer.invoke('system:stats'),
  getWeather:          ()                  => ipcRenderer.invoke('system:weather'),
  onWeatherUpdate:     (cb: (text: string) => void) => {
    const fn = (_e: any, text: string) => cb(text)
    ipcRenderer.on('system:weather', fn)
    return () => ipcRenderer.removeListener('system:weather', fn)
  },
  getScreenTime:       ()                  => ipcRenderer.invoke('screentime:get'),
  resetScreenTime:     (scope?: 'today' | 'all') => ipcRenderer.invoke('screentime:reset', scope),
  readClipboard:       ()                  => ipcRenderer.invoke('clipboard:read'),
  writeClipboard:      (item: any)         => ipcRenderer.invoke('clipboard:write', item),
  openExternal:        (url: string)       => ipcRenderer.invoke('system:openExternal', url),
  getRecorderState:    ()                  => ipcRenderer.invoke('recorder:getState'),
  getRecorderSources:  ()                  => ipcRenderer.invoke('recorder:getSources'),
  startRecording:      (p?: { source?: string }) => ipcRenderer.invoke('recorder:start', p),
  pauseRecording:      ()                  => ipcRenderer.invoke('recorder:pause'),
  stopRecording:       ()                  => ipcRenderer.invoke('recorder:stop'),
  onRecorderState:     (cb: (s: any) => void) => {
    const fn = (_e: any, s: any) => cb(s)
    ipcRenderer.on('recorder:state', fn)
    return () => ipcRenderer.removeListener('recorder:state', fn)
  },
  getPathForFile:      (file: File)        => webUtils.getPathForFile(file),
  pickFiles:           ()                  => ipcRenderer.invoke('files:pick'),
  openFile:            (p: string)         => ipcRenderer.invoke('files:open', p),
  revealFile:          (p: string)         => ipcRenderer.invoke('files:reveal', p),
  copyFile:            (p: string)         => ipcRenderer.invoke('files:copy', p),
  getFilePreview:      (p: string)         => ipcRenderer.invoke('files:preview', p),
  startFileDrag:       (p: string)         => ipcRenderer.send('files:dragStart', p),

  // Window
  resizeIsland:   (w: number, h: number) => ipcRenderer.invoke('island:resize', w, h),
  openFocus:      (mins: number, secLeft: number) => ipcRenderer.invoke('focus:open', mins, secLeft),
  toggleControls: ()                     => ipcRenderer.invoke('window:toggleControls'),
  openSettings:   ()                     => ipcRenderer.invoke('window:openSettings'),

  // Push from main (return unsubscribe functions for React StrictMode cleanup)
  onMediaPush: (cb: (m: any) => void) => {
    const fn = (_e: any, m: any) => cb(m)
    ipcRenderer.on('media:push', fn)
    return () => ipcRenderer.removeListener('media:push', fn)
  },
  onMediaChanged: (cb: (m: any) => void) => {
    const fn = (_e: any, m: any) => cb(m)
    ipcRenderer.on('media:changed', fn)
    return () => ipcRenderer.removeListener('media:changed', fn)
  },
  onVolumeChanged: (cb: (v: number) => void) => {
    const fn = (_e: any, v: number) => cb(v)
    ipcRenderer.on('volume:changed', fn)
    return () => ipcRenderer.removeListener('volume:changed', fn)
  },
  onNotification: (cb: (n: any) => void) => {
    const fn = (_e: any, n: any) => cb(n)
    ipcRenderer.on('notification:new', fn)
    return () => ipcRenderer.removeListener('notification:new', fn)
  },
  onClipboardChanged: (cb: (c: any) => void) => {
    const fn = (_e: any, c: any) => cb(c)
    ipcRenderer.on('clipboard:changed', fn)
    return () => ipcRenderer.removeListener('clipboard:changed', fn)
  },
  onFocusSync: (cb: (s: { mins: number; secLeft: number; running: boolean }) => void) => {
    const fn = (_e: any, s: any) => cb(s)
    ipcRenderer.on('focus:sync', fn)
    return () => ipcRenderer.removeListener('focus:sync', fn)
  },
  onCursorOutside: (cb: () => void) => {
    const fn = () => cb()
    ipcRenderer.on('island:cursor-outside', fn)
    return () => ipcRenderer.removeListener('island:cursor-outside', fn)
  },
  onVisibilityChange: (cb: (visible: boolean) => void) => {
    const fn = (_e: any, v: boolean) => cb(v)
    ipcRenderer.on('island:visibility', fn)
    return () => ipcRenderer.removeListener('island:visibility', fn)
  },
  getBackdropWallpaper: () => ipcRenderer.invoke('backdrop:get'),
  onBackdropWallpaper: (cb: (data: any) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('backdrop:wallpaper', fn)
    return () => ipcRenderer.removeListener('backdrop:wallpaper', fn)
  }
})
